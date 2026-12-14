(function () {
  'use strict';
  const { h } = DP;
  const E = window.SniperEngine;
  const NUM_BOTS = 4;

  const RULES = `
<p><strong>Goal:</strong> grow your stack from <strong>60</strong> to <strong>${E.TARGET} chips</strong> to escape the prison. If you run out of chips, you are eliminated. You play against 4 bots at one table.</p>
<h3>Cards and hands</h3>
<ul>
<li>The deck has 40 cards: the numbers <strong>1 to 10</strong>, four copies of each. There are no suits, so there are no flushes.</li>
<li>Each player gets <strong>2 secret cards</strong>. There are <strong>4 community cards</strong> that everyone shares.</li>
<li>Your hand is the best 5 cards out of your 6 (2 secret + 4 community). Ranks, from best to worst:
<ol><li><strong>Four Card</strong> (four of a number)</li><li><strong>Full House</strong> (a triple plus a pair)</li><li><strong>Straight</strong> (5 in a row, such as 4-5-6-7-8; 1 is low only)</li><li><strong>Triple</strong></li><li><strong>Two Pair</strong></li><li><strong>One Pair</strong></li><li><strong>High Card</strong></li></ol></li>
<li>Within a rank, higher numbers win, and then the kickers (the remaining highest cards) decide. A complete tie splits the pot.</li>
</ul>
<h3>A hand, step by step</h3>
<ol>
<li><strong>Ante:</strong> everyone puts in ${E.ANTE} chip. Two community cards are turned face up.</li>
<li><strong>Betting round 1:</strong> starting left of the dealer, each player checks, bets or raises, calls, or folds.</li>
<li>The other <strong>two community cards</strong> are revealed.</li>
<li><strong>Betting round 2.</strong></li>
<li><strong>Snipe phase:</strong> each player still in the hand, in turn, may name one exact hand, a rank plus its top number, such as "Straight to 8" or "Pair of 7s". You can also pass. Everyone hears the snipes as they are made.</li>
<li><strong>Showdown:</strong> any hand that matches a snipe exactly is <strong>disqualified</strong> and cannot win. The best hand that was not sniped takes the whole pot. Careful: a snipe hits <em>every</em> matching hand, including the sniper's own.</li>
</ol>
<h3>What the "top number" means</h3>
<ul>
<li>Four Card, Triple, One Pair: the number that is repeated.</li>
<li>Full House: the number of the triple.</li>
<li>Two Pair: the higher pair.</li>
<li>Straight: its highest card.</li>
<li>High Card: the highest card.</li>
</ul>
<h3>End of the game</h3>
<ul>
<li>After each hand, any player with <strong>${E.TARGET}+ chips escapes</strong> and leaves the table. If you escape, <strong>you win</strong>.</li>
<li>If a player hits <strong>0 chips</strong>, they are eliminated and the match ends at once. If that player is a bot, you survive and win. If it is you, you lose.</li>
</ul>
<h3>House rules (gaps in the source, filled in for this version)</h3>
<ul>
<li>The table has 5 players: you and 4 bots. The dealer button moves one seat left each hand.</li>
<li><strong>Table cap:</strong> in each hand, no one can put in more than <strong>${E.MAX_CAP} chips</strong> in total (ante included), or more than the <em>smallest stack</em> at the table had when the hand began, if that is lower. This avoids side pots and stops one hand from deciding the whole match.</li>
<li>Each betting round allows at most ${E.MAX_RAISES} bets or raises. Raises can be any size up to the cap.</li>
<li>If every hand at showdown is sniped, the pot is split among all of them. Odd chips go to the players closest to the dealer's left.</li>
<li>If everyone else folds, the last player wins the pot and there is no snipe phase.</li>
<li>Only players still in the hand may snipe, once each. A snipe that someone else already called does nothing extra.</li>
<li>There is a limit of <strong>${E.MAX_HANDS} hands</strong>. If no one has been eliminated by then, the player at the table with the fewest chips is eliminated. If you are tied for fewest, you lose.</li>
<li>If everyone else escapes and you are the only player left, you are eliminated.</li>
</ul>
<h3>Controls</h3>
<p>Tap the buttons. On a keyboard: <strong>F</strong> fold, <strong>C</strong> check/call, <strong>R</strong> raise (the selected size), <strong>A</strong> raise to the cap, <strong>P</strong> pass a snipe, <strong>Enter</strong> next hand.</p>`;

  const app = DP.mount({ id: 's2-sniper-holdem', rules: RULES });

  let g = null, gen = 0, logger = null, keyMap = {};
  let els = {};
  // Network play (see docs/ARCHITECTURE.md). Local play keeps mode 'local' and me = 0.
  const SEATS = NUM_BOTS + 1;
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net host: DPNet player id per seat ('host' = this device), undefined = bot
  let me = 0;            // seat shown on this screen
  let clientPending = false; // net client: an ask is waiting for this player's input
  const isNetHost = () => mode === 'net' && room && room.role === 'host';
  const isClient = () => mode === 'net' && room && room.role === 'client';
  const remote = (i) => isNetHost() && !!seatIds[i] && seatIds[i] !== 'host';
  const humanSeat = (i) => (g && g.humans ? g.humans.indexOf(i) >= 0 : i === 0);

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const fn = keyMap[e.key.toLowerCase()];
    if (fn) { e.preventDefault(); fn(); }
  });

  const card = (v, hidden) => hidden ? h('span', { class: 'dp-cardface back', 'aria-label': 'hidden card' }, '?') : h('span', { class: 'dp-cardface' + (v % 2 === 0 ? ' red' : '') }, String(v));

  function buildLayout() {
    DP.clear(app.main);
    els.status = h('div', { class: 'dp-status' });
    els.seats = h('div', { class: 'sh-seats' });
    els.table = h('div', { class: 'sh-table' });
    els.me = h('div', { class: 'sh-me' });
    els.actions = h('div', { class: 'sh-actions dp-card' });
    const wrap = h('div', { class: 'sh-wrap' }, els.status, els.seats, els.table, els.me, els.actions);
    app.main.appendChild(wrap);
    logger = DP.log(wrap);
    if (isNetHost()) { const add = logger.add; logger.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
  }

  function start() {
    gen++;
    keyMap = {};
    mode = 'local'; me = 0;
    const names = ['You'].concat(DP.botNames(NUM_BOTS));
    g = E.newGame(names);
    buildLayout();
    run(gen);
  }

  /** Net host: seat 0 is the host, then clients in join order, then bots. */
  function newNetGame() {
    gen++;
    keyMap = {};
    mode = 'net'; me = 0;
    const ps = room.players.slice(0, SEATS);
    seatIds = ps.map((p) => p.id);
    const names = ps.map((p) => p.name).concat(DP.botNames(SEATS - ps.length));
    g = E.newGame(names, { humans: ps.map((p, i) => i) });
    buildLayout();
    run(gen);
  }

  const alive = (my) => my === gen;
  // Note: native append() would stringify null, so filter falsy children.
  function fill(el, ...nodes) { DP.clear(el); nodes.filter(Boolean).forEach((n) => el.appendChild(n)); return el; }
  const say = (msgs) => (msgs || []).forEach((m) => logger.add(m));

  function render() {
    if (!g || !els.status) return;
    const mine = g.players[me];
    const sd = g.lastShowdown;
    const reveal = g.phase === 'handover' && sd && !sd.uncontested;
    fill(els.status, 
      h('span', { class: 'dp-pill' }, 'Hand ' + Math.max(1, g.handNo) + '/' + g.maxHands),
      h('span', { class: 'dp-pill accent' }, 'Pot ' + g.pot),
      h('span', { class: 'dp-pill' + (mine.stack >= E.TARGET ? ' good' : mine.stack < 20 ? ' bad' : '') }, 'You ' + mine.stack + ' / ' + E.TARGET),
      h('span', { class: 'dp-pill' }, 'Cap ' + g.cap));

    DP.clear(els.seats);
    g.players.forEach((p, i) => {
      if (i === me) return;
      const tags = [];
      if (mode === 'net' && humanSeat(i)) tags.push(h('span', { class: 'sh-tag' }, 'player'));
      if (i === g.dealer && !p.escaped) tags.push(h('span', { class: 'sh-tag' }, 'D'));
      if (p.escaped) tags.push(h('span', { class: 'sh-tag good' }, 'escaped'));
      else if (p.folded) tags.push(h('span', { class: 'sh-tag' }, 'folded'));
      const won = sd && sd.winners.indexOf(i) >= 0 && g.phase === 'handover';
      let cards = null, sub;
      if (!p.escaped && g.handNo > 0) {
        const show = reveal && sd.hands[i];
        cards = h('div', { class: 'sh-cards' }, show ? p.hole.map((c) => card(c)) : [card(0, true), card(0, true)]);
        if (show) {
          const hv = sd.hands[i];
          sub = (hv.sniped ? '🎯 SNIPED: ' : '') + E.describe(hv.value);
        } else sub = p.folded ? 'out of this hand' : 'in: ' + p.contrib;
      } else sub = p.escaped ? 'safe with ' + p.stack : '';
      els.seats.appendChild(h('div', { class: 'sh-seat' + (g.toAct === i ? ' turn' : '') + (p.folded ? ' folded' : '') + (p.escaped ? ' escaped' : '') + (won ? ' win' : '') },
        h('div', { class: 'sh-name' }, h('span', null, p.name), h('span', null, '🪙 ' + p.stack)),
        h('div', { class: 'dp-row', style: { gap: '4px' } }, tags),
        cards, h('div', { class: 'sh-sub' }, sub)));
    });

    fill(els.table, 
      h('div', { class: 'sh-label' }, 'Community'),
      h('div', { class: 'sh-cards' }, g.community.length ? g.community.map((c, k) => card(c, k >= g.shown)) : [0, 1, 2, 3].map(() => card(0, true))),
      g.snipes.length ? h('div', { class: 'sh-snipes' }, g.snipes.map((s) => h('span', { class: 'sh-snipe' }, '🎯 ' + g.players[s.by].name + ': ' + E.snipeLabel(s)))) : null);

    const myBest = g.handNo > 0 && !mine.escaped && mine.hole.length ? E.evalHand(mine.hole.concat(g.community.slice(0, g.shown))) : null;
    const mySniped = reveal && sd.hands[me] && sd.hands[me].sniped;
    els.me.className = 'sh-me' + (g.toAct === me ? ' turn' : '');
    const youLabel = mode === 'net' ? 'You (' + mine.name + ')' : 'You';
    fill(els.me, 
      h('div', { class: 'sh-cards' }, mine.hole.length && !mine.escaped ? mine.hole.map((c) => card(c)) : null),
      h('div', { class: 'dp-stack', style: { gap: '2px', minWidth: 0 } },
        h('strong', null, youLabel + (g.dealer === me ? ' (dealer)' : '') + (mine.escaped ? ', escaped' : mine.folded ? ', folded' : '')),
        myBest ? h('span', { class: 'dp-small' + (mySniped ? ' sh-warn' : '') }, (mySniped ? '🎯 SNIPED: ' : (g.shown < 4 ? 'So far: ' : 'Best: ')) + E.describe(myBest)) : null,
        h('span', { class: 'dp-small dp-muted' }, mine.escaped ? 'You escaped with ' + mine.stack + ' chips. Watching the table.' : 'Chips in this hand: ' + mine.contrib)));
    if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** What seat i may see: own hole cards, revealed community cards, showdown hands. No deck, RNG or bot styles. */
  function viewFor(i) {
    const sd = g.lastShowdown;
    const reveal = g.phase === 'handover' && sd && !sd.uncontested;
    const players = g.players.map((p, j) => ({
      name: p.name, stack: p.stack, folded: p.folded, escaped: p.escaped, contrib: p.contrib, roundBet: p.roundBet, acted: p.acted,
      hole: !p.escaped && (j === i || (reveal && sd.hands[j])) ? p.hole.slice() : [],
    }));
    const v = {
      handNo: g.handNo, maxHands: g.maxHands, humans: g.humans.slice(), players, dealer: g.dealer, pot: g.pot,
      community: g.community.map((c, k) => (k < g.shown ? c : 0)), shown: g.shown, phase: g.phase, toAct: g.toAct,
      currentBet: g.currentBet, raises: g.raises, cap: g.cap, snipes: g.snipes, snipeOrder: g.snipeOrder, snipeTurn: g.snipeTurn,
      over: g.over, result: g.result, lastShowdown: sd,
    };
    return JSON.parse(JSON.stringify({ g: v, me: i }));
  }

  function setActions(...nodes) { fill(els.actions, ...nodes.filter(Boolean)); }

  /** Text for the action box while someone else is deciding. */
  function idleText() {
    if (!g) return 'Waiting for the host…';
    if (g.over) return 'Game over.';
    if (g.phase === 'bet1' || g.phase === 'bet2') return g.toAct >= 0 ? g.players[g.toAct].name + ' is thinking…' : '';
    if (g.phase === 'snipe') { const i = E.currentSniper(g); return i >= 0 && g.players[i] ? g.players[i].name + ' takes aim…' : ''; }
    if (g.phase === 'handover') return isClient() ? 'Waiting for the host to deal the next hand…' : '';
    return 'Waiting for the host…';
  }

  // ---------- Human betting ----------
  function humanBet() {
    return new Promise((resolve) => {
      const L = E.legal(g);
      let size = Math.min(L.maxTo, Math.max(L.minTo, g.currentBet + 2));
      const done = (a) => { keyMap = {}; resolve(a); };
      const sizeLbl = h('strong', null, '');
      const raiseBtn = h('button', { class: 'dp-btn primary', onclick: () => done({ type: 'raise', to: size }) }, '');
      const upd = () => { sizeLbl.textContent = String(size); raiseBtn.textContent = (g.currentBet === 0 ? 'Bet ' : 'Raise to ') + size + ' (R)'; };
      const step = (d) => { size = Math.max(L.minTo, Math.min(L.maxTo, size + d)); upd(); };
      upd();
      const callLabel = L.canCheck ? 'Check (C)' : 'Call ' + L.toCall + ' (C)';
      const basic = h('div', { class: 'dp-row' },
        h('button', { class: 'dp-btn', onclick: () => done({ type: 'fold' }) }, 'Fold (F)'),
        h('button', { class: 'dp-btn' + (L.canRaise ? '' : ' primary'), onclick: () => done({ type: L.canCheck ? 'check' : 'call' }) }, callLabel));
      const raiseRow = L.canRaise ? h('div', { class: 'dp-stack', style: { gap: '6px' } },
        h('div', { class: 'dp-row' },
          h('button', { class: 'dp-btn small', onclick: () => step(-5), 'aria-label': 'minus 5' }, '−5'),
          h('button', { class: 'dp-btn small', onclick: () => step(-1), 'aria-label': 'minus 1' }, '−1'),
          h('span', { class: 'dp-pill' }, 'to ', sizeLbl),
          h('button', { class: 'dp-btn small', onclick: () => step(1), 'aria-label': 'plus 1' }, '+1'),
          h('button', { class: 'dp-btn small', onclick: () => step(5), 'aria-label': 'plus 5' }, '+5')),
        h('div', { class: 'dp-row' }, raiseBtn,
          h('button', { class: 'dp-btn', onclick: () => done({ type: 'raise', to: L.maxTo }) }, 'Cap ' + L.maxTo + ' (A)'))) : h('div', { class: 'dp-small dp-muted' }, L.maxTo <= g.currentBet ? 'You are at the table cap.' : 'No more raises this round.');
      setActions(h('div', { class: 'dp-small' }, h('strong', null, 'Your move. '), 'Pot ' + g.pot + (L.toCall ? ', ' + L.toCall + ' to call.' : '.')), basic, raiseRow);
      keyMap = {
        f: () => done({ type: 'fold' }),
        c: () => done({ type: L.canCheck ? 'check' : 'call' }),
        k: () => done({ type: L.canCheck ? 'check' : 'call' }),
      };
      if (L.canRaise) { keyMap.r = () => done({ type: 'raise', to: size }); keyMap.a = () => done({ type: 'raise', to: L.maxTo }); }
    });
  }

  // ---------- Human snipe ----------
  function humanSnipe() {
    return new Promise((resolve) => {
      let cat = null, top = null;
      const myVal = E.bestOf(g, me);
      const done = (s) => { keyMap = {}; resolve(s); };
      const catGrid = h('div', { class: 'sh-grid' });
      const numGrid = h('div', { class: 'sh-nums' });
      const info = h('div', { class: 'dp-small' });
      const fire = h('button', { class: 'dp-btn primary', disabled: true, onclick: () => { if (cat && top) done({ cat, top }); } }, 'Snipe!');
      const draw = () => {
        DP.clear(catGrid);
        [7, 6, 5, 4, 3, 2, 1].forEach((c) => catGrid.appendChild(h('button', { class: 'dp-btn' + (cat === c ? ' sel' : ''), onclick: () => { cat = c; if (E.SNIPE_TOPS[c].indexOf(top) < 0) top = null; draw(); } }, E.CATS[c])));
        DP.clear(numGrid);
        if (cat) for (let n = 1; n <= 10; n++) {
          const ok = E.SNIPE_TOPS[cat].indexOf(n) >= 0;
          numGrid.appendChild(h('button', { class: 'dp-btn' + (top === n ? ' sel' : ''), disabled: !ok, onclick: () => { top = n; draw(); } }, String(n)));
        }
        DP.clear(info);
        if (cat && top) {
          const s = { cat, top };
          info.append(h('span', null, 'Target: ', h('strong', null, E.snipeLabel(s))));
          if (E.keyOf(myVal) === cat + ':' + top) info.append(h('div', { class: 'sh-warn' }, '⚠ This matches your own hand! You would disqualify yourself.'));
          if (g.snipes.some((x) => x.cat === cat && x.top === top)) info.append(h('div', { class: 'sh-warn' }, 'Already sniped by someone else.'));
        } else info.append(h('span', { class: 'dp-muted' }, cat ? 'Pick the top number.' : 'Pick a hand rank, then its top number.'));
        fire.disabled = !(cat && top);
      };
      draw();
      setActions(h('div', { class: 'dp-small' }, h('strong', null, 'Snipe! '), 'Name a hand to disqualify. Your hand: ' + E.describe(myVal) + '.'),
        catGrid, numGrid, info,
        h('div', { class: 'dp-row' }, h('button', { class: 'dp-btn', onclick: () => done(null) }, 'Pass (P)'), fire));
      keyMap = { p: () => done(null), enter: () => { if (cat && top) done({ cat, top }); } };
    });
  }

  function waitNext(label) {
    return new Promise((resolve) => {
      const go = () => { keyMap = {}; resolve(); };
      const b = h('button', { class: 'dp-btn primary block', onclick: go }, label);
      setActions(b);
      keyMap = { enter: go, ' ': go, n: go };
      b.focus();
    });
  }

  // ---------- Decisions: local tap, remote device (bot takes over if they drop), or bot ----------
  const BET_TYPES = ['fold', 'check', 'call', 'raise'];
  function cleanBet(a) {
    if (!a || BET_TYPES.indexOf(a.type) < 0) return null;
    if (a.type !== 'raise') return { type: a.type };
    const to = Number(a.to);
    return Number.isFinite(to) ? { type: 'raise', to } : null;
  }
  function cleanSnipe(s) { return s && typeof s === 'object' ? { cat: Number(s.cat), top: Number(s.top) } : null; }

  async function decideBet(i, my) {
    if (i === me && !remote(i)) return humanBet();
    setActions(h('div', { class: 'dp-muted' }, g.players[i].name + ' is thinking…'));
    if (remote(i)) {
      const a = cleanBet(await room.ask(seatIds[i], 'bet', viewFor(i), { fallback: () => E.botBet(g) }));
      if (!alive(my)) return null;
      return a || E.botBet(g);
    }
    await DP.sleep(650);
    if (!alive(my)) return null;
    return E.botBet(g);
  }
  async function decideSnipe(i, my) {
    if (i === me && !remote(i)) return humanSnipe();
    setActions(h('div', { class: 'dp-muted' }, g.players[i].name + ' takes aim…'));
    if (remote(i)) return cleanSnipe(await room.ask(seatIds[i], 'snipe', viewFor(i), { fallback: () => E.botSnipe(g) }));
    await DP.sleep(800);
    if (!alive(my)) return null;
    return E.botSnipe(g);
  }

  function handToast(seat) {
    const sd = g.lastShowdown;
    if (sd && sd.winners.indexOf(seat) >= 0) return 'You win ' + (sd.uncontested ? sd.pot : sd.won[seat]) + ' chips!';
    if (sd && sd.hands[seat] && sd.hands[seat].sniped) return '🎯 Your hand was sniped!';
    return null;
  }

  async function run(my) {
    logger.add('Welcome to the prison table. Reach ' + E.TARGET + ' chips to escape.');
    render();
    while (!g.over) {
      say(E.startHand(g));
      render();
      // Betting rounds
      while (g.phase === 'bet1' || g.phase === 'bet2') {
        const i = g.toAct;
        render();
        const a = await decideBet(i, my);
        if (!alive(my)) return;
        const prevShown = g.shown;
        say(E.act(g, a));
        render();
        if (g.shown !== prevShown) { await DP.sleep(500); if (!alive(my)) return; }
      }
      // Snipe phase
      while (g.phase === 'snipe') {
        const i = E.currentSniper(g);
        render();
        const s = await decideSnipe(i, my);
        if (!alive(my)) return;
        say(E.applySnipe(g, s));
        render();
      }
      const t = handToast(me);
      if (t) DP.toast(t);
      if (isNetHost()) seatIds.forEach((id, i) => { if (remote(i)) { const m = handToast(i); if (m) room.push(id, 'toast', m); } });
      say(E.endHand(g));
      render();
      if (!g.over) { await waitNext('Next hand ▶'); if (!alive(my)) return; }
    }
    await DP.sleep(600);
    if (!alive(my)) return;
    if (isNetHost()) {
      setActions(h('button', { class: 'dp-btn primary block', onclick: newNetGame }, 'Play again'));
      seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'result', viewFor(i)); });
      return showNetResult();
    }
    setActions(h('button', { class: 'dp-btn primary block', onclick: start }, 'Play again'));
    const r = g.result, me0 = g.players[0];
    let title, text;
    if (r.reason === 'escape') { title = 'You escaped!'; text = 'You reached ' + me0.stack + ' chips in ' + g.handNo + ' hands and walked out of the prison.'; }
    else if (r.win) { title = 'You survived'; text = g.players[r.eliminated].name + ' was eliminated' + (r.reason === 'time' ? ' with the fewest chips at the hand limit' : ' after running out of chips') + '. You finish with ' + me0.stack + ' chips.'; }
    else if (r.reason === 'bust') { title = 'Eliminated'; text = 'You ran out of chips after ' + g.handNo + (g.handNo === 1 ? ' hand.' : ' hands.'); }
    else if (r.reason === 'last') { title = 'Eliminated'; text = 'Everyone else escaped and you were the last prisoner left.'; }
    else { title = 'Eliminated'; text = 'You had the fewest chips (' + me0.stack + ') when the ' + g.maxHands + '-hand limit was reached.'; }
    DP.showResult({ win: r.win, title, text, onAgain: start });
  }

  // ---------- Network result: each device reports its own seat ----------
  function showNetResult() {
    const r = g.result, p = g.players[me];
    const out = r.eliminated != null ? g.players[r.eliminated] : null;
    let title, text, win;
    if (p.escaped) { win = true; title = 'You escaped!'; text = 'You reached ' + p.stack + ' chips and walked out of the prison.'; }
    else if (r.eliminated === me) {
      win = false; title = 'Eliminated';
      if (r.reason === 'bust') text = 'You ran out of chips after ' + g.handNo + (g.handNo === 1 ? ' hand.' : ' hands.');
      else if (r.reason === 'last') text = 'Everyone else escaped and you were the last prisoner left.';
      else text = 'You had the fewest chips (' + p.stack + ') when the ' + g.maxHands + '-hand limit was reached.';
    } else {
      win = true; title = 'You survived';
      text = (out ? out.name + ' was eliminated' + (r.reason === 'time' ? ' with the fewest chips at the hand limit' : r.reason === 'last' ? ' as the last prisoner left' : ' after running out of chips') + '. ' : '') + 'You finish with ' + p.stack + ' chips.';
    }
    DP.showResult({ win, title, text, onAgain: netAgain });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Net client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(els.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { g = v.g; me = v.me; };
    const idle = () => { if (!clientPending) setActions(h('div', { class: 'dp-muted' }, idleText())); };
    room.on('view', (v) => { apply(v); render(); idle(); });
    room.on('log', (m) => logger.add(m));
    room.on('toast', (m) => DP.toast(m));
    room.on('result', (v) => { apply(v); render(); idle(); showNetResult(); });
    room.on('cancel', () => { clientPending = false; keyMap = {}; if (g) { render(); idle(); } });
    const ask = (fn) => async (v) => {
      apply(v); render();
      clientPending = true;
      const a = await fn();
      clientPending = false;
      idle();
      return a;
    };
    room.onAsk('bet', ask(humanBet));
    room.onAsk('snipe', ask(humanSnipe));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-sniper-holdem', min: 2, max: SEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
