(function () {
  'use strict';
  const { h } = DP;
  const E = window.TreasureIslandEngine;
  const C = E.CFG;


  const RULES = `
<p><strong>Goal:</strong> explore a 9×9 island, open clue boxes for points, and use the clues to dig up the hidden treasure. Finish with the <strong>most points</strong>. Anyone left with <strong>${C.SAFE_LINE} points or fewer</strong> at the end takes a penalty. You play against 3 bots.</p>
<h3>The island</h3>
<ul>
<li>81 squares (columns A–I, rows 1–9). Some hold a <strong>red dot</strong> (<span style="color:var(--accent)">●</span>). You can only ever stand on red dots.</li>
<li>⚓ is the dock, where everyone starts. 📦 are the <strong>10 clue boxes</strong> (worth 3, 3, 4, 4, 5, 5, 6, 6, 8 and 10 points). The treasure is buried under one of the plain red dots (never the dock or a box).</li>
<li>Obstacles: 🪨 <strong>walls</strong> block every arrow. 🌊 <strong>water</strong> and 🚧 <strong>fences</strong> block normal arrows, but <strong>bridge arrows</strong> pass over them.</li>
</ul>
<h3>Arrow cards</h3>
<ul>
<li>Normal arrows (↑ ↓ ← →) and bridge arrows (⇑ ⇓ ⇐ ⇒, blue). Playing an arrow moves your piece in that direction to the <strong>next red dot</strong> in a straight line. You can't play it if a wall (or water/fence, for a normal arrow) or the edge of the island comes first.</li>
<li>Each arrow card is used up when played. Everyone starts with 2 random normal arrows and ${C.START_POINTS} points.</li>
</ul>
<h3>Each round (${C.ROUNDS} rounds)</h3>
<ol>
<li><strong>Auction.</strong> ${C.CARDS_PER_PLAYER * 4} arrow cards are revealed. Everyone secretly bids points (0 is allowed). <strong>Everyone pays their own bid.</strong> Highest bid picks first (ties: the player with fewer points goes first, then random).</li>
<li><strong>Draft.</strong> In bid order each player takes 1 card, then in reverse order each takes a 2nd card (a snake draft). Everyone ends with 2 new cards.</li>
<li><strong>Explore.</strong> In bid order, each player plays as many arrow cards as they like (you may save cards for later rounds).</li>
</ol>
<h3>Clue boxes</h3>
<ul>
<li>The <strong>first</strong> player to land on a box scores its full value. Anyone landing on it later scores just <strong>1 point</strong>. Either way, you read the box's <strong>clue</strong>: a true statement about where the treasure is. Clues are private. Bots learn only from the boxes they open themselves.</li>
<li>All 10 clues together always point to exactly one spot.</li>
</ul>
<h3>Digging</h3>
<ul>
<li>While standing on a plain red dot during your Explore turn, you may <strong>dig</strong> by discarding any one arrow card. If the treasure is there, you claim it for <strong>+${C.TREASURE_BONUS} points</strong> and it is revealed to everyone. Otherwise you learn only that it isn't there. Only one player can claim the treasure.</li>
<li>Squares that match all your clues so far are outlined in gold with a <strong>?</strong>.</li>
</ul>
<h3>End of game</h3>
<ul>
<li>After round ${C.ROUNDS}, the player with the most points wins (you win if you are tied for first).</li>
<li>Anyone with ${C.SAFE_LINE} points or fewer is <strong>penalised</strong> (on the show, they lost a Piece).</li>
</ul>
<h3>House rules</h3>
<p class="dp-muted">The source only says this: an 81-square board with fences, water and walls; 10 clue boxes worth points; arrows that connect red dots, bought at auction; a hidden treasure; and a penalty at 20 points or less. These details were invented for this version: the starting 20 points used as auction money, the all-pay sealed bid with a snake draft, the "slide to the next red dot" arrow movement, bridge arrows, the 1-point late-box payout, digging by discarding a card, the +${C.TREASURE_BONUS} treasure bonus in place of stealing Pieces, and the ${C.ROUNDS}-round limit.</p>
<h3>Controls</h3>
<p class="dp-muted">Tap cards to bid, draft, or move. Keyboard: ←↑→↓ play a matching arrow (normal first), D digs, Enter finishes your turn or confirms your bid, +/− changes your bid.</p>`;

  const app = DP.mount({ id: 's2-treasure-island', rules: RULES });

  const NSEATS = 4;
  let st, names, colors, log, gen = 0;
  let els = {};
  let keyHandler = null;
  let ui = { phase: 'auction', activePi: -1, msg: '' };

  // ---------- Network play ----------
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net host: DPNet player id per seat ('host' = this device, null = bot)
  let me = 0;            // seat index of the person looking at this screen
  let isHuman = [true, false, false, false];
  let asking = false;    // net client: an ask from the host is on screen
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (i) => isNetHost() && !!seatIds[i] && seatIds[i] !== 'host';
  const localHuman = (i) => isHuman[i] && !remote(i);

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  const cardEl = (card, extra) => h('span', { class: 'ti-card' + (card.bridge ? ' bridge' : '') }, E.cardLabel(card), extra ? h('small', null, extra) : null);
  /** Name of seat pi as seen by seat viewer. */
  const label = (pi, viewer) => (mode === 'net' ? names[pi] + (pi === viewer ? ' (you)' : '') : (pi === viewer ? 'You' : names[pi]));
  const who = (pi) => label(pi, me);
  const handCount = (p) => (p.handN != null ? p.handN : p.hand.length);

  /** Log a line. f(whoFn, viewer) builds the text for one viewer; remote seats get their own wording. */
  function say(f) {
    log.add(f(who, me));
    if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'log', f((pi) => label(pi, i), i)); });
  }
  /** Private toast for seat pi (this screen or a remote device). */
  function notify(pi, text, ms) {
    if (pi === me && localHuman(pi)) DP.toast(text, ms);
    else if (remote(pi)) room.push(seatIds[pi], 'toast', { text, ms: ms || 2200 });
  }

  function start() {
    mode = 'local'; room = null; seatIds = []; me = 0;
    newGame();
  }

  function newGame() {
    gen++;
    keyHandler = null;
    if (mode === 'net') {
      const ps = room.players.slice(0, NSEATS);
      names = ps.map((p) => p.name).concat(DP.botNames(NSEATS - ps.length));
      seatIds = ps.map((p) => p.id).concat(Array(NSEATS - ps.length).fill(null));
      isHuman = seatIds.map((id) => !!id);
      me = 0;
    } else {
      names = ['You'].concat(DP.botNames(3));
      isHuman = [true, false, false, false];
    }
    colors = DP.COLORS.slice(0, NSEATS);
    st = E.newGame(names, { humanIndex: me });
    ui = { phase: 'auction', activePi: -1, msg: '' };
    buildLayout();
    if (mode === 'net') say((w) => 'Everyone lands at the dock ⚓ (' + E.cellName(st.start) + ') with ' + C.START_POINTS + ' points and 2 arrows. Seats: ' + names.map((n, i) => w(i) + (isHuman[i] ? '' : ' (bot)')).join(', ') + '.');
    else log.add('You land at the dock ⚓ (' + E.cellName(st.start) + ') with ' + C.START_POINTS + ' points and 2 arrows. Find the treasure!');
    renderAll();
    gameLoop(gen);
  }

  function buildLayout() {
    DP.clear(app.main);
    els.status = h('div', { class: 'dp-status' });
    els.players = h('div', { class: 'ti-players' });
    els.board = h('div', { class: 'ti-board', role: 'img', 'aria-label': 'Island map' });
    els.legend = h('div', { class: 'ti-legend' }, '● red dot · ⚓ dock · 📦 clue box (value) · 📭 opened by you · 🪨 wall · 🌊 water · 🚧 fence · ✕ you dug · ? possible treasure');
    els.action = h('div', { class: 'dp-card dp-stack' });
    els.clues = h('div', { class: 'dp-card' });
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, els.status, els.players, els.board, els.legend, els.action, els.clues, logWrap));
    log = DP.log(logWrap);
  }

  // ---------- Rendering ----------
  function renderStatus() {
    const mine = st.players[me];
    const phaseName = { auction: 'Auction', draft: 'Draft', explore: 'Explore', over: 'Finished' }[ui.phase] || '';
    DP.clear(els.status);
    if (mode === 'net') els.status.append(h('span', { class: 'dp-pill', style: { borderColor: colors[me] } }, 'You: ' + names[me]));
    els.status.append(
      h('span', { class: 'dp-pill accent' }, 'Round ' + Math.max(1, st.round) + '/' + C.ROUNDS),
      h('span', { class: 'dp-pill' }, phaseName),
      h('span', { class: 'dp-pill ' + (mine.points <= C.SAFE_LINE ? 'bad' : 'good') }, '★ ' + mine.points + ' pts'),
      h('span', { class: 'dp-pill' }, '📦 ' + Object.keys(st.boxOwner).length + '/10 opened'),
      h('span', { class: 'dp-pill' }, st.treasureFoundBy == null ? '💎 hidden' : '💎 ' + who(st.treasureFoundBy)));
  }

  function renderPlayers() {
    DP.clear(els.players);
    st.players.forEach((p, i) => {
      els.players.appendChild(h('div', { class: 'ti-player' + (p.points <= C.SAFE_LINE ? ' danger' : '') + (ui.activePi === i ? ' active' : '') },
        h('span', { class: 'sw', style: { background: colors[i] } }),
        h('span', { class: 'nm' }, who(i)),
        h('span', { class: 'pts' }, p.points + '★'),
        h('span', { class: 'dp-muted' }, '🃏' + handCount(p)),
        h('span', { class: 'dp-muted dp-small' }, E.cellName(p.pos))));
    });
  }

  function renderBoard(dests) {
    const mine = st.players[me];
    const cands = mine.clues.length && st.treasureFoundBy == null && !st.over ? new Set(E.candidates(st, me)) : new Set();
    const destSet = new Set(dests || []);
    DP.clear(els.board);
    els.board.appendChild(h('div', { class: 'ti-hdr top' }));
    for (let c = 0; c < E.N; c++) els.board.appendChild(h('div', { class: 'ti-hdr top' }, E.COLS[c]));
    for (let r = 0; r < E.N; r++) {
      els.board.appendChild(h('div', { class: 'ti-hdr' }, String(r + 1)));
      for (let c = 0; c < E.N; c++) {
        const i = E.idx(r, c);
        const cell = st.cells[i];
        let cls = 'ti-cell';
        let content = null; let val = null;
        if (cell.t === 'wall') { cls += ' wall'; content = '🪨'; }
        else if (cell.t === 'water') { cls += ' water'; content = '🌊'; }
        else if (cell.t === 'fence') { cls += ' fence'; content = '🚧'; }
        else if (cell.dot) {
          const box = st.boxes[i];
          const showTreasure = st.treasure != null && i === st.treasure && (st.treasureFoundBy != null || st.over);
          if (showTreasure) content = h('span', { class: 'ti-icon' }, '💎');
          else if (i === st.start) content = h('span', { class: 'ti-icon' }, '⚓');
          else if (box) {
            const opened = mine.opened.includes(i);
            if (opened) cls += ' opened';
            content = h('span', { class: 'ti-icon' }, opened ? '📭' : '📦');
            if (!opened) val = st.boxOwner[i] == null ? box.value : C.LATE_BOX;
          } else content = h('span', { class: 'ti-dot' });
          if (cands.has(i)) cls += ' cand';
          if (mine.dug.includes(i) && !showTreasure) cls += ' dug';
          if (destSet.has(i)) cls += ' dest';
        }
        const toks = st.players.map((p, pi) => (p.pos === i ? h('span', { class: 'ti-tok' + (pi === me ? ' me' : ''), style: { background: colors[pi] } }) : null)).filter(Boolean);
        els.board.appendChild(h('div', { class: cls, title: E.cellName(i) },
          content, val != null ? h('span', { class: 'ti-val' }, String(val)) : null,
          toks.length ? h('div', { class: 'ti-tokens' }, toks) : null));
      }
    }
  }

  function renderClues() {
    const mine = st.players[me];
    const items = mine.clues.map((b) => h('li', null, h('strong', null, E.cellName(b) + ': '), st.boxes[b].clue.text));
    let tail;
    if (st.treasureFoundBy != null && st.treasure != null) tail = h('p', { class: 'dp-small dp-muted' }, 'The treasure was dug up at ' + E.cellName(st.treasure) + ' by ' + who(st.treasureFoundBy) + '.');
    else if (mine.clues.length) { const n = E.candidates(st, me).length; tail = h('p', { class: 'dp-small dp-muted' }, n + ' possible treasure spot' + (n === 1 ? '' : 's') + ' left (gold ?).'); }
    else tail = h('p', { class: 'dp-small dp-muted' }, 'No clues yet. Open a 📦 to learn where the treasure might be.');
    DP.clear(els.clues).appendChild(h('div', null, h('strong', null, 'Your clues (' + mine.clues.length + '/10)'), items.length ? h('ol', { class: 'ti-clues' }, items) : null, tail));
  }

  function renderAll(dests) { renderStatus(); renderPlayers(); renderBoard(dests); renderClues(); pushViews(); }

  function setAction(...children) { DP.clear(els.action); children.forEach((c) => c && els.action.appendChild(c)); }

  function handRow(pi) {
    const p = st.players[pi];
    return p.hand.length ? h('div', { class: 'ti-cards' }, p.hand.map((c) => cardEl(c))) : h('span', { class: 'dp-muted dp-small' }, 'No cards.');
  }

  /** Host: show a waiting line here and send fresh views to every remote seat. */
  function hostWait(text, withLot) {
    ui.msg = text;
    setAction(h('strong', null, text), withLot ? h('div', { class: 'ti-cards' }, st.lot.map((c) => cardEl(c))) : null);
  }

  // ---------- Network views ----------
  /** Everything seat v may see: public map + boxes, its own hand/clues/digs. No treasure, rng, other clues or hands. */
  function viewFor(v) {
    const pv = st.players[v];
    const showT = st.treasureFoundBy != null || st.over;
    const boxes = {};
    for (const k of Object.keys(st.boxes)) boxes[k] = { value: st.boxes[k].value, clue: pv.opened.includes(+k) ? st.boxes[k].clue : null };
    const view = {
      cells: st.cells, start: st.start, dots: st.dots, plain: st.plain, boxes,
      boxOwner: st.boxOwner, round: st.round, phase: st.phase, lot: st.lot, order: st.order, picks: st.picks || [],
      treasureFoundBy: st.treasureFoundBy, over: st.over, treasure: showT ? st.treasure : null,
      players: st.players.map((p, i) => ({
        name: p.name, pos: p.pos, points: p.points, handN: p.hand.length,
        hand: i === v ? p.hand : [], opened: i === v ? p.opened : [], clues: i === v ? p.clues : [], dug: i === v ? p.dug : [],
      })),
    };
    return JSON.parse(JSON.stringify({ st: view, names, colors, ui, me: v }));
  }
  function pushViews() {
    if (!isNetHost()) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }
  function ask(pi, kind, fallback) {
    const id = seatIds[pi];
    return room.ask(id, kind, viewFor(pi), { fallback, graceMs: room.isOnline(id) ? undefined : 3000 });
  }

  // ---------- Human phases (this screen) ----------
  function humanBid(g) {
    return new Promise((resolve) => {
      const mine = st.players[me];
      let bid = 0;
      const num = h('span', { class: 'num' }, '0');
      const set = (v) => { bid = DP.clamp(v, 0, mine.points); num.textContent = String(bid); };
      const done = () => { if (g !== gen) return; keyHandler = null; resolve(bid); };
      setAction(
        h('strong', null, 'Auction: ' + st.lot.length + ' cards on offer'),
        h('div', { class: 'ti-cards' }, st.lot.map((c) => cardEl(c))),
        h('div', { class: 'dp-small dp-muted' }, 'Everyone pays their bid. Higher bids pick earlier (snake draft, 2 cards each). Points spent count against your final score.'),
        h('div', { class: 'dp-small' }, 'Your hand: '), handRow(me),
        h('div', { class: 'dp-row' },
          h('div', { class: 'ti-stepper' },
            h('button', { class: 'dp-btn', 'aria-label': 'Lower bid', onclick: () => set(bid - 1) }, '−'),
            num,
            h('button', { class: 'dp-btn', 'aria-label': 'Raise bid', onclick: () => set(bid + 1) }, '+')),
          h('button', { class: 'dp-btn primary', onclick: done }, 'Place bid')));
      keyHandler = (e) => {
        if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(bid + 1); e.preventDefault(); }
        else if (e.key === '-' || e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(bid - 1); e.preventDefault(); }
        else if (e.key === 'Enter') { e.preventDefault(); done(); }
      };
    });
  }

  function humanPick(g, nth) {
    return new Promise((resolve) => {
      const pickBtns = st.lot.map((c, k) => h('button', {
        class: 'ti-card' + (c.bridge ? ' bridge' : ''), 'aria-label': 'Take ' + (c.bridge ? 'bridge ' : '') + 'arrow ' + c.dir,
        onclick: () => { if (g !== gen) return; resolve(k); },
      }, E.cardLabel(c)));
      setAction(
        h('strong', null, 'Your pick (' + nth + '): tap a card to take it'),
        h('div', { class: 'ti-cards' }, pickBtns),
        h('div', { class: 'dp-small' }, 'Your hand: '), handRow(me));
    });
  }

  /** One explore decision on this screen: {type:'move'|'dig', hi} or {type:'end'}. Does not change st. */
  function exploreStep(g) {
    return new Promise((resolve) => {
      let done = false;
      const out = (a) => { if (g !== gen || done) return; done = true; keyHandler = null; resolve(a); };
      const mine = st.players[me];
      const doDig = async () => {
        if (g !== gen || done || !E.canDig(st, me)) return;
        const v = await DP.modal({
          title: 'Dig at ' + E.cellName(mine.pos) + '?',
          html: '<p>Discard one arrow card to dig here.</p>',
          buttons: [{ label: 'Cancel', value: -1 }].concat(mine.hand.map((c, k) => ({ label: 'Discard ' + E.cardLabel(c), value: k }))),
        });
        if (v == null || v < 0) return;
        out({ type: 'dig', hi: v });
      };
      const legal = E.legalHand(st, me);
      const legalIdx = new Map(legal.map((x) => [x.i, x.to]));
      renderAll(legal.map((x) => x.to));
      const btns = mine.hand.map((c, k) => {
        const to = legalIdx.get(k);
        return h('button', {
          class: 'ti-card' + (c.bridge ? ' bridge' : ''), disabled: to == null,
          'aria-label': (c.bridge ? 'Bridge arrow ' : 'Arrow ') + c.dir + (to != null ? ' to ' + E.cellName(to) : ' (blocked)'),
          onclick: () => out({ type: 'move', hi: k }),
        }, E.cardLabel(c), h('small', null, to != null ? '→' + E.cellName(to) : 'blocked'));
      });
      const canDig = E.canDig(st, me);
      setAction(
        h('strong', null, 'Your turn to explore, at ' + E.cellName(mine.pos)),
        mine.hand.length ? h('div', { class: 'ti-cards' }, btns) : h('span', { class: 'dp-muted' }, 'You have no cards left.'),
        h('div', { class: 'dp-small dp-muted' }, 'Blue-outlined squares are where your playable cards lead. Unused cards carry over to later rounds.'),
        h('div', { class: 'dp-row' },
          canDig ? h('button', { class: 'dp-btn', onclick: doDig }, '⛏ Dig here') : null,
          h('button', { class: 'dp-btn primary', onclick: () => out({ type: 'end' }) }, 'End turn')));
      keyHandler = (e) => {
        const map = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R' };
        if (map[e.key]) {
          e.preventDefault();
          const l = E.legalHand(st, me).filter((x) => x.card.dir === map[e.key]);
          l.sort((a, b) => (a.card.bridge ? 1 : 0) - (b.card.bridge ? 1 : 0));
          if (l.length) out({ type: 'move', hi: l[0].i }); else DP.toast('No playable ' + E.ARROW[map[e.key]] + ' card');
        } else if (e.key === 'd' || e.key === 'D') { e.preventDefault(); doDig(); }
        else if (e.key === 'Enter') { e.preventDefault(); out({ type: 'end' }); }
      };
    });
  }

  // ---------- Narration ----------
  function narrateMove(ev) {
    say((w, v) => {
      let msg = w(ev.pi) + ' played ' + E.cardLabel(ev.card) + ' and moved ' + E.cellName(ev.from) + ' → ' + E.cellName(ev.to);
      if (ev.box) {
        msg += ev.first ? ', and was first to open the box there (+' + ev.gained + ')' : ', and opened an already-opened box (+' + ev.gained + ')';
        msg += ev.pi === v ? '. New clue!' : ', reading its clue.';
      } else msg += '.';
      return msg;
    });
    if (ev.box) notify(ev.pi, '📦 +' + ev.gained + ': ' + ev.clue.text, 4200);
  }

  function narrateDig(ev) {
    if (ev.found) say((w) => '💎 ' + w(ev.pi) + ' dug at ' + E.cellName(ev.at) + ' and FOUND THE TREASURE! (+' + ev.gained + ')');
    else say((w) => '⛏ ' + w(ev.pi) + ' discarded ' + E.cardLabel(ev.card) + ' to dig at ' + E.cellName(ev.at) + ', but found nothing.');
  }

  // ---------- Decisions (host / local) ----------
  function bidFor(g, i) {
    const bot = () => E.botBid(st, i);
    if (remote(i)) {
      return ask(i, 'bid', bot).then((b) => (Number.isInteger(b) && b >= 0 && b <= st.players[i].points ? b : bot()));
    }
    if (localHuman(i)) {
      return humanBid(g).then((b) => {
        if (mode === 'net' && g === gen) setAction(h('span', { class: 'dp-muted' }, 'Bid placed (' + b + '). Waiting for the others…'));
        return b;
      });
    }
    return Promise.resolve(bot());
  }

  /** Validates an explore answer from a remote seat; returns null when it is not a legal action. */
  function legalAction(pi, a) {
    if (!a || typeof a !== 'object') return null;
    if (a.type === 'end') return a;
    const p = st.players[pi];
    if (!Number.isInteger(a.hi) || a.hi < 0 || a.hi >= p.hand.length) return null;
    if (a.type === 'move') return E.destOf(st, pi, p.hand[a.hi]) >= 0 ? a : null;
    if (a.type === 'dig') return E.canDig(st, pi) ? a : null;
    return null;
  }
  const botAction = (pi) => { const a = E.botNextAction(st, pi); return a ? { type: a.type, hi: a.handIndex } : { type: 'end' }; };

  function applyAction(pi, a) {
    if (a.type === 'dig') {
      const ev = E.dig(st, pi, a.hi);
      narrateDig(ev);
      notify(pi, ev.found ? '💎 You found the treasure! +' + C.TREASURE_BONUS : 'Nothing here…');
    } else narrateMove(E.playCard(st, pi, a.hi));
  }

  // ---------- Game loop ----------
  async function gameLoop(g) {
    while (!st.over) {
      E.startRound(st);
      ui.phase = 'auction'; ui.activePi = -1; ui.msg = 'Everyone is choosing a secret bid…';
      say(() => '— Round ' + st.round + ': ' + st.lot.length + ' arrow cards up for auction: ' + st.lot.map(E.cardLabel).join(' '));
      renderAll();
      const bids = await Promise.all(st.players.map((p, i) => bidFor(g, i)));
      if (g !== gen) return;
      hostWait('Revealing bids…');
      pushViews();
      await DP.sleep(500); if (g !== gen) return;
      const { order, picks } = E.resolveBids(st, bids);
      say((w) => 'Bids: ' + order.map((i) => w(i) + ' ' + bids[i]).join(', ') + '. Pick order: ' + order.map(w).join(' → ') + '.');
      ui.phase = 'draft';
      renderAll();

      for (let k = 0; k < picks.length; k++) {
        const pi = picks[k];
        ui.activePi = pi;
        if (localHuman(pi)) {
          ui.msg = names[pi] + ' is choosing a card…';
          renderPlayers(); pushViews();
          const li = await humanPick(g, k < order.length ? '1st' : '2nd');
          if (g !== gen) return;
          const c = E.pickCard(st, pi, li);
          say((w) => w(pi) + ' took ' + E.cardLabel(c) + '.');
        } else if (remote(pi)) {
          hostWait(names[pi] + ' is choosing a card…', true);
          renderPlayers(); pushViews();
          const bot = () => E.botPick(st, pi);
          let li = await ask(pi, 'pick', bot);
          if (g !== gen) return;
          if (!Number.isInteger(li) || li < 0 || li >= st.lot.length) li = bot();
          const c = E.pickCard(st, pi, li);
          say((w) => w(pi) + ' took ' + E.cardLabel(c) + '.');
        } else {
          hostWait(names[pi] + ' is choosing…', true);
          renderPlayers(); pushViews();
          await DP.sleep(650); if (g !== gen) return;
          const c = E.pickCard(st, pi, E.botPick(st, pi));
          say((w) => w(pi) + ' took ' + E.cardLabel(c) + '.');
        }
        renderAll();
      }

      ui.phase = 'explore';
      for (const pi of order) {
        ui.activePi = pi; ui.msg = names[pi] + ' is exploring…';
        renderAll();
        if (localHuman(pi)) {
          for (let guard = 0; guard < 60; guard++) {
            const a = await exploreStep(g);
            if (g !== gen) return;
            if (a.type === 'end') break;
            applyAction(pi, a);
          }
          if (g !== gen) return;
          renderAll();
        } else if (remote(pi)) {
          hostWait(names[pi] + ' is exploring…');
          let acted = false;
          for (let guard = 0; guard < 60; guard++) {
            const a = legalAction(pi, await ask(pi, 'explore', () => botAction(pi)));
            if (g !== gen) return;
            if (!a || a.type === 'end') break;
            acted = true;
            applyAction(pi, a);
            renderAll();
          }
          if (!acted) say((w) => w(pi) + ' stays put and holds ' + st.players[pi].hand.length + ' card(s).');
        } else {
          hostWait(names[pi] + ' is exploring…');
          pushViews();
          await DP.sleep(450); if (g !== gen) return;
          let a, acted = false, guard = 0;
          while ((a = E.botNextAction(st, pi)) && guard++ < 30) {
            acted = true;
            if (a.type === 'dig') narrateDig(E.dig(st, pi, a.handIndex));
            else narrateMove(E.playCard(st, pi, a.handIndex));
            renderAll();
            await DP.sleep(600); if (g !== gen) return;
          }
          if (!acted) say((w) => w(pi) + ' stays put and holds ' + st.players[pi].hand.length + ' card(s).');
        }
      }
      ui.activePi = -1;
      E.endRound(st);
    }
    ui.phase = 'over'; ui.msg = 'Game over';
    renderAll();
    finish();
  }

  function finish() {
    const res = E.results(st).map((r) => ({ i: r.i, points: r.points, treasure: r.treasure, penalty: r.penalty, best: r.best, rank: r.rank }));
    const info = { res, treasure: st.treasure, foundBy: st.treasureFoundBy };
    if (isNetHost()) room.push('*', 'result', info);
    showFinal(info);
  }

  function again() {
    if (mode !== 'net') return start();
    if (room.role === 'host') return newGame();
    DP.toast('Waiting for the host to start the next game…');
  }

  /** Result screen for the seat on this screen (me). */
  function showFinal(info) {
    const res = info.res;
    const mine = res.find((r) => r.i === me);
    const lines = res.map((r) => '<li>' + DP.esc(who(r.i)) + ': <strong>' + r.points + '</strong>' +
      (r.treasure ? ' 💎' : '') + (r.penalty ? ' <span style="color:var(--bad)">(penalty)</span>' : '') + '</li>').join('');
    const where = info.foundBy != null
      ? 'The treasure at ' + E.cellName(info.treasure) + ' was dug up by ' + DP.esc(who(info.foundBy)) + '.'
      : 'Nobody found the treasure. It was at ' + E.cellName(info.treasure) + '.';
    if (mode !== 'net') log.add('Game over. ' + where.replace(/<[^>]+>/g, ''));
    else if (isNetHost()) say(() => 'Game over. ' + where.replace(/<[^>]+>/g, ''));
    const canAgain = mode !== 'net' || room.role === 'host';
    setAction(h('strong', null, 'Game over'), canAgain ? h('button', { class: 'dp-btn primary', onclick: again }, 'Play again') : h('span', { class: 'dp-muted' }, 'Waiting for ' + room.hostName + ' to start another game…'));
    let title;
    if (mine.best) title = mine.penalty ? 'Top score… barely' : 'You win!';
    else title = mine.penalty ? 'Penalty!' : 'Safe, but outscored';
    const rankLine = mode === 'net' ? '<p>You finished <strong>#' + mine.rank + '</strong> of ' + res.length + '.</p>' : '';
    DP.showResult({
      win: mine.best,
      title,
      html: '<p>' + where + '</p>' + rankLine + '<ol>' + lines + '</ol><p class="dp-muted">' +
        (mine.penalty ? 'You ended at ' + C.SAFE_LINE + ' points or fewer, so you take the penalty.' : 'You finished above ' + C.SAFE_LINE + ' points, so you are safe.') + '</p>',
      onAgain: again,
    });
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(els.action, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { st = v.st; names = v.names; colors = v.colors; ui = v.ui; me = v.me; };
    const showWait = () => {
      if (!st) return;
      const lot = (ui.phase === 'auction' || ui.phase === 'draft') && st.lot.length && !st.over;
      setAction(h('strong', null, ui.msg || 'Waiting…'), lot ? h('div', { class: 'ti-cards' }, st.lot.map((c) => cardEl(c))) : null,
        h('div', { class: 'dp-small' }, 'Your hand: '), handRow(me));
    };
    const answer = (fn) => (v) => {
      apply(v); asking = true; gen++; renderAll();
      return fn(gen).then((x) => { asking = false; return x; });
    };
    room.on('view', (v) => { if (asking) return; apply(v); renderAll(); if (!st.over) showWait(); });
    room.on('log', (m) => log.add(m));
    room.on('toast', (t) => DP.toast(t.text, t.ms));
    room.on('result', (info) => showFinal(info));
    room.on('cancel', () => { asking = false; gen++; keyHandler = null; showWait(); });
    room.onAsk('bid', answer((g) => humanBid(g).then((b) => { setAction(h('span', { class: 'dp-muted' }, 'Bid placed (' + b + '). Waiting for the others…')); return b; })));
    room.onAsk('pick', answer((g) => humanPick(g, st.picks.length - st.lot.length < st.order.length ? '1st' : '2nd')));
    room.onAsk('explore', answer((g) => exploreStep(g).then((a) => { setAction(h('span', { class: 'dp-muted' }, a.type === 'end' ? 'Turn ended.' : 'Moving…')); return a; })));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-treasure-island', min: 2, max: NSEATS });
    if (!r) return start();
    room = r;
    mode = 'net';
    if (room.role === 'host') newGame(); else netClient();
  })();
})();
