(function () {
  'use strict';
  const { h } = DP;
  const E = window.HitStayEngine;

  const RULES = `
<p><strong>Goal:</strong> finish with the most chips. Each hand, the player whose card total is <em>closest</em> to a random target number wins the pot. You play against 4 bots.</p>
<h3>Setup</h3>
<ul>
<li>5 players, 40 chips each (the show's 30 chips + 10 for choosing "Personal Gain").</li>
<li>Deck (reshuffled every hand, 39 cards): <b>−1</b>×4, <b>1</b>×8, <b>2</b>×7, <b>3</b>×6, <b>4</b>×5, <b>5</b>×4, <b>6</b>×3, <b>7</b>×2. Low cards are common, high cards are rare.</li>
</ul>
<h3>A hand</h3>
<ol>
<li><b>Target:</b> the dealer rolls an 8-sided die showing 5–12. That is the target number.</li>
<li><b>Ante:</b> everyone pays the ante into the pot.</li>
<li><b>Deal &amp; reveal:</b> everyone gets 3 face-down cards and secretly picks one to turn face up. All picks are revealed together.</li>
<li><b>Betting round 1</b> (see below).</li>
<li><b>Hit or Stay:</b> going around the table, each player still in either <b>Hits</b> (takes a face-up card) or <b>Stays</b>. Once you stay you are locked. This repeats until everyone has stayed.</li>
<li><b>Betting round 2.</b></li>
<li><b>Showdown:</b> hidden cards are flipped. Each hand's total is compared to the target; under or over doesn't matter, only the distance does. Closest wins the pot.</li>
</ol>
<h3>Betting</h3>
<ul>
<li>Action starts left of the dealer. Check or bet when nobody has bet. Once someone bets, you call, raise, or fold. A fold forfeits everything you've put into the pot.</li>
<li>A round ends when everyone still in has matched the highest bet. If all but one player folds, that player takes the pot without showing.</li>
</ul>
<h3>House rules</h3>
<p><em>These fill gaps in the show's rules:</em></p>
<ul>
<li><b>House rule – ante:</b> 1 chip for hands 1–4, 2 for hands 5–8, 3 for hands 9–12.</li>
<li><b>House rule – raises:</b> the minimum bet is the ante. A raise must be at least as big as the previous raise. A round allows at most 3 bets or raises. You can't bet more than the biggest opponent stack can match.</li>
<li><b>House rule – all-in &amp; side pots:</b> if you can't cover a bet you may go all-in. You can then only win the part of the pot you matched, as in poker.</li>
<li><b>House rule – hand size:</b> a hand holds at most 7 cards (4 hits).</li>
<li><b>House rule – ties:</b> equally close hands split the pot. Odd chips go to the tied player nearest the dealer's left.</li>
<li><b>House rule – end:</b> a player with 0 chips is eliminated. The game ends after 12 hands, when one player is left, or when you are eliminated. <b>You win if you finish 1st</b> (ties for 1st count). The "Greater Good" pot vote is left out.</li>
</ul>
<h3>Online play</h3>
<p>Host or join a room to play with up to 5 people on their own devices. Bots fill the empty seats. Online, the game ends after 12 hands, when one player is left, or when every human is out. A player who drops for 20 seconds is covered by a bot for that decision.</p>
<h3>Controls</h3>
<p>Tap the buttons. Keyboard: <b>1/2/3</b> pick a card to reveal, <b>H</b> hit, <b>S</b> stay, <b>C</b> check/call, <b>R</b> bet/raise, <b>F</b> fold, <b>Enter</b> continue.</p>`;

  const app = DP.mount({ id: 's3-hit-stay', rules: RULES });

  const SEATS = 5;
  let g, log, els, showAll, token = 0, keyHandler = null;
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net host: DPNet player id per seat ('host' = this device; undefined = bot)
  let me = 0;            // seat shown as "You" on this screen
  let banner = null;     // what the table is waiting for: {kind:'wait', seat, verb} | {kind:'text', text} | {kind:'done', ...}
  let curTurn = null;    // seat highlighted as acting
  let revealAsking = false; // this screen is choosing a card to reveal
  let clientAsking = false; // net client: an ask from the host is on screen
  const isHostNet = () => mode === 'net' && room.role === 'host';
  const remote = (i) => isHostNet() && !!seatIds[i] && seatIds[i] !== 'host';
  const fast = () => DP.sleep(450);
  const slow = () => DP.sleep(800);

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (e.target && (e.target.tagName === 'INPUT')) return;
    if (keyHandler) keyHandler(e);
  });

  function cardEl(c, opts) {
    opts = opts || {};
    if (opts.back) return h('div', { class: 'dp-cardface back hs-card', 'aria-label': 'Hidden card' });
    const cls = 'dp-cardface hs-card' + (c.v < 0 ? ' red' : '') + (opts.mine ? ' hs-mine' : '') + (opts.cls ? ' ' + opts.cls : '');
    return h('div', { class: cls, onclick: opts.onclick, role: opts.onclick ? 'button' : null, tabindex: opts.onclick ? '0' : null },
      c.v < 0 ? '−1' : String(c.v), opts.mine ? h('small', null, '🔒') : null);
  }

  function render(turnSeat) {
    if (!g || !els) return;
    curTurn = turnSeat == null ? null : turnSeat;
    const hd = g.h;
    DP.clear(els.status);
    els.status.append(
      h('span', { class: 'dp-pill' }, 'Hand ' + g.handNo + '/' + g.maxHands),
      h('span', { class: 'dp-pill accent' }, '🎯 Target ' + (hd ? hd.target : '–')),
      h('span', { class: 'dp-pill' }, '💰 Pot ' + (hd ? E.pot(g) + potExtra() : 0)),
      h('span', { class: 'dp-pill' }, 'Ante ' + E.anteFor(Math.max(1, g.handNo))));
    DP.clear(els.table);
    for (const p of g.players) {
      const hp = hd ? hd.ps[p.seat] : null;
      const mine = p.seat === me;
      const tags = [];
      if (p.seat === g.dealer) tags.push(h('span', { class: 'hs-tag hs-dealer', title: 'Dealer' }, 'D'));
      if (p.out) tags.push(h('span', { class: 'hs-tag bad' }, 'OUT'));
      else if (hp && hp.folded) tags.push(h('span', { class: 'hs-tag' }, 'folded'));
      else if (hp) {
        if (hp.allIn) tags.push(h('span', { class: 'hs-tag gold' }, 'all-in'));
        if (hd.phase !== 'reveal' && hd.phase !== 'bet1' && hp.stayed) tags.push(h('span', { class: 'hs-tag' }, 'stayed'));
        if (hp.bet > 0 && hd.phase.startsWith('bet')) tags.push(h('span', { class: 'hs-tag gold' }, 'bet ' + hp.bet));
      }
      const cards = h('div', { class: 'hs-cards' });
      let totalLine = null;
      if (hp && hp.inHand && !p.out) {
        const reveal = showAll && !hp.folded;
        hp.cards.forEach((c, i) => {
          if (mine) {
            const pickable = revealAsking && hd.phase === 'reveal' && hp.revealed < 0;
            cards.appendChild(cardEl(c, { mine: !c.up, cls: pickable ? 'hs-pick' : '', onclick: pickable ? () => pickResolve && pickResolve(i) : null }));
          } else if ((c.up || reveal) && c.v != null) cards.appendChild(cardEl(c, { cls: !c.up ? 'hs-flip' : '' }));
          else cards.appendChild(cardEl(null, { back: true }));
        });
        if (mine || (reveal && hp.cards.every((c) => c.v != null))) {
          const t = E.sum(hp.cards);
          totalLine = h('span', { class: 'hs-total' }, '= ' + t + ' (off by ' + Math.abs(t - hd.target) + ')');
        } else {
          const vis = hp.cards.filter((c) => c.up && c.v != null);
          if (vis.length) totalLine = h('span', { class: 'hs-total dp-muted' }, 'showing ' + E.sum(vis) + ' + ' + (hp.cards.length - vis.length) + ' hidden');
        }
      }
      const win = hd && hd.winners && hd.winners.includes(p.seat);
      els.table.appendChild(h('div', { class: 'hs-seat' + (mine ? ' me' : '') + (turnSeat === p.seat ? ' turn' : '') + (win ? ' win' : '') + (p.out || (hp && hp.folded) ? ' dim' : '') },
        h('div', { class: 'hs-head' },
          h('span', { class: 'hs-dot', style: { background: DP.COLORS[p.seat] } }),
          h('strong', null, mine ? 'You' : p.name), tags,
          h('span', { class: 'dp-grow' }),
          h('span', { class: 'hs-chips' }, '🪙 ' + p.chips)),
        cards, totalLine));
    }
    if (isHostNet()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }
  let potExtraVal = 0;
  const potExtra = () => potExtraVal;

  /** Everything seat w may see: no RNG, no deck order, no bot personalities, no face-down cards but its own (until a showdown). */
  function viewFor(w) {
    const hd = g.h;
    const players = g.players.map((p) => ({ name: p.name, seat: p.seat, human: p.human, chips: p.chips, out: p.out, outHand: p.outHand }));
    let hv = null;
    if (hd) {
      hv = {
        target: hd.target, ante: hd.ante, phase: hd.phase, currentBet: hd.currentBet, raises: hd.raises, minRaise: hd.minRaise,
        bettingRound: hd.bettingRound, turn: hd.turn, winners: hd.winners ? hd.winners.slice() : null,
        deck: new Array(hd.deck.length).fill(0), // only the count matters to the client (can I still hit?)
        ps: hd.ps.map((hp) => ({
          seat: hp.seat, inHand: hp.inHand, folded: hp.folded, stayed: hp.stayed, allIn: hp.allIn,
          committed: hp.committed, bet: hp.bet, acted: hp.acted, revealed: hp.revealed,
          cards: hp.cards.map((c) => (c.up || hp.seat === w || (showAll && !hp.folded)) ? { v: c.v, up: c.up } : { v: null, up: false }),
        })),
      };
    }
    return {
      g: { players, handNo: g.handNo, maxHands: g.maxHands, dealer: g.dealer, over: g.over, totalChips: g.totalChips, h: hv },
      me: w, showAll: !!showAll, potExtra: potExtraVal, turn: curTurn, banner,
    };
  }

  let pickResolve = null;
  /** Render buttons and wait for one. buttons: [{label, value, key, primary, disabled}] */
  function ask(prompt, buttons, extra, extraKey) {
    return new Promise((resolve) => {
      DP.clear(els.actions);
      els.prompt.textContent = prompt;
      const done = (v) => { keyHandler = null; pickResolve = null; DP.clear(els.actions); resolve(v); };
      if (extra) els.actions.appendChild(extra(done));
      const row = h('div', { class: 'dp-row hs-btns' });
      for (const b of buttons) row.appendChild(h('button', { class: 'dp-btn' + (b.primary ? ' primary' : ''), disabled: !!b.disabled, onclick: () => done(b.value) }, b.label));
      els.actions.appendChild(row);
      keyHandler = (e) => {
        const k = e.key.toLowerCase();
        const b = buttons.find((x) => !x.disabled && x.key === k);
        if (b) { e.preventDefault(); done(b.value); }
        else if (extraKey && extraKey(k, done)) e.preventDefault();
      };
      pickResolve = (i) => done(i);
    });
  }

  /** Name of seat s as seen by viewer w ("You" for the viewer). */
  const name = (s, w) => (s === (w == null ? me : w) ? 'You' : g.players[s].name);
  /** "You hit" / "Bob hits" for viewer w. */
  const nv = (s, w, base, third) => name(s, w) + ' ' + (s === w ? base : third);
  /** Add a log line, phrased for each screen (local, and every remote seat on a net host). */
  function say(fn) {
    log.add(fn(me));
    if (isHostNet()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'log', fn(i)); });
  }

  function bannerText(b, w) {
    if (!b) return '';
    if (b.kind === 'wait') return name(b.seat, w) + (b.seat === w ? ' are ' : ' is ') + b.verb + '…';
    if (b.kind === 'text') return b.text;
    if (b.kind === 'done') {
      const won = b.awards[w] || 0;
      return b.byFold ? (won ? 'Everyone folded — you take ' + won + '.' : name(b.winners[0], w) + ' takes the pot uncontested.')
        : (won ? 'You win ' + won + ' chips!' : 'Winner: ' + b.winners.map((s) => name(s, w)).join(' & ') + '.');
    }
    return '';
  }
  /** Host side: set what the table is waiting for (shown as the prompt and sent to remote screens on the next render). */
  function setBanner(b) { banner = b; els.prompt.textContent = bannerText(b, me); }

  async function humanReveal() {
    revealAsking = true;
    render(curTurn);
    const v = await ask('Tap one of your cards (or press 1/2/3) to reveal it to everyone.', [
      { label: 'Reveal 1st', value: 0, key: '1' }, { label: 'Reveal 2nd', value: 1, key: '2' }, { label: 'Reveal 3rd', value: 2, key: '3' }]);
    revealAsking = false;
    return v;
  }

  function raiseWidget(L, potNow, done) {
    let val = L.minTo;
    const valEl = h('strong', { class: 'hs-val' }, String(val));
    const setV = (x) => { val = DP.clamp(Math.round(x), L.minTo, L.maxTo); valEl.textContent = String(val); go.textContent = (L.currentBet === 0 ? 'Bet ' : 'Raise to ') + val; };
    const go = h('button', { class: 'dp-btn primary', onclick: () => done({ type: 'raise', to: val }) }, '');
    const quick = (label, x) => h('button', { class: 'dp-btn small', onclick: () => setV(x) }, label);
    setV(val);
    const wrap = h('div', { class: 'hs-raise' },
      h('div', { class: 'dp-row' },
        h('button', { class: 'dp-btn', 'aria-label': 'Less', onclick: () => setV(val - 1) }, '−'), valEl,
        h('button', { class: 'dp-btn', 'aria-label': 'More', onclick: () => setV(val + 1) }, '+'), go),
      h('div', { class: 'dp-row' },
        quick('Min', L.minTo), quick('½ pot', L.currentBet + potNow / 2), quick('Pot', L.currentBet + potNow), quick('Max', L.maxTo)));
    wrap._get = () => val;
    return wrap;
  }

  async function humanBet() {
    const L = E.legal(g, me);
    const potNow = E.pot(g);
    const buttons = [];
    if (L.canCheck) buttons.push({ label: 'Check', value: { type: 'check' }, key: 'c', primary: true });
    else buttons.push({ label: (L.toCall >= L.chips ? 'Call all-in ' : 'Call ') + L.toCall, value: { type: 'call' }, key: 'c', primary: true });
    buttons.push({ label: 'Fold', value: { type: 'fold' }, key: 'f' });
    const prompt = L.canCheck ? 'Your turn. Check, or make a bet?' : 'Bet to you: ' + L.toCall + ' to call (pot ' + potNow + ').';
    let widget = null;
    return ask(prompt, buttons, L.canRaise ? (done) => { widget = raiseWidget(L, potNow, done); return widget; } : null,
      (k, done) => { if (k === 'r' && widget) { done({ type: 'raise', to: widget._get() }); return true; } return false; });
  }

  function humanHit() {
    const t = E.sum(g.h.ps[me].cards);
    const can = E.canHit(g, me);
    return ask('Your total is ' + t + ' (target ' + g.h.target + '). Hit or stay?' + (can ? '' : ' (hand full)'),
      [{ label: 'Hit', value: true, key: 'h', primary: can && t < g.h.target, disabled: !can },
       { label: 'Stay', value: false, key: 's', primary: !(can && t < g.h.target) }]);
  }

  function describe(res, w) {
    const ai = res.allIn ? ' (all-in)' : '';
    const s = res.seat;
    switch (res.type) {
      case 'fold': return nv(s, w, 'fold', 'folds') + '.';
      case 'check': return nv(s, w, 'check', 'checks') + '.';
      case 'call': return nv(s, w, 'call', 'calls') + ' ' + (res.amount != null ? res.amount : '') + ai + '.';
      case 'bet': return nv(s, w, 'bet', 'bets') + ' ' + res.to + ai + '.';
      case 'raise': return nv(s, w, 'raise', 'raises') + ' to ' + res.to + ai + '.';
    }
    return '';
  }

  // ---------- One decision path: this screen, a remote device (bot covers a drop), or a bot ----------
  const isLocalHuman = (s) => s === me && g.players[s].human && !remote(s);

  function cleanBet(a, s) {
    if (a && typeof a === 'object' && ['fold', 'check', 'call', 'raise'].includes(a.type)) return { type: a.type, to: Number(a.to) };
    return E.botBetDecision(g, s);
  }

  async function decide(s, kind, local, bot, delay) {
    if (remote(s)) return room.ask(seatIds[s], kind, viewFor(s), { fallback: bot });
    if (isLocalHuman(s)) return local();
    if (delay) await delay();
    return bot();
  }

  async function bettingRound(label, myTok) {
    E.beginBetting(g);
    say(() => '— ' + label + ' —');
    let s;
    while ((s = E.nextToAct(g)) !== -1) {
      if (myTok !== token) return;
      setBanner({ kind: 'wait', seat: s, verb: 'thinking' });
      render(s);
      const bot = () => E.botBetDecision(g, s);
      let action = await decide(s, 'bet', humanBet, bot, slow);
      if (myTok !== token) return;
      if (remote(s)) action = cleanBet(action, s);
      const res = E.act(g, s, action);
      say((w) => describe(res, w));
    }
    render();
  }

  async function hitPhase(myTok) {
    E.beginHits(g);
    say(() => '— Hit or Stay —');
    let s;
    while ((s = E.nextToHit(g)) !== -1) {
      if (myTok !== token) return;
      setBanner({ kind: 'wait', seat: s, verb: 'deciding' });
      render(s);
      const wantHit = await decide(s, 'hit', humanHit, () => E.botHitDecision(g, s), fast);
      if (myTok !== token) return;
      if (wantHit === true && E.canHit(g, s)) {
        const v = E.hit(g, s);
        say((w) => nv(s, w, 'hit', 'hits') + ' and draw' + (s === w ? '' : 's') + ' a ' + v + '.');
      } else {
        E.stay(g, s);
        say((w) => nv(s, w, 'stay', 'stays') + '.');
      }
    }
    render();
  }

  async function playHand(myTok) {
    showAll = false;
    const hd = E.startHand(g);
    say((w) => '━━ Hand ' + g.handNo + ': ' + name(g.dealer, w) + ' deal' + (g.dealer === w ? '' : 's') + ', the die shows 🎯 ' + hd.target + '. Ante ' + hd.ante + '. ━━');
    setBanner({ kind: 'text', text: 'Everyone picks one card to reveal…' });
    render();
    await fast();
    if (myTok !== token) return;
    // Simultaneous secret picks: ask everyone in parallel, then flip all picks together.
    const picks = {};
    await Promise.all(hd.ps.filter((hp) => hp.inHand).map(async (hp) => {
      const s = hp.seat;
      const bot = () => E.botRevealChoice(g, s);
      let v = await decide(s, 'reveal', humanReveal, bot, null);
      if (!(v === 0 || v === 1 || v === 2)) v = bot();
      picks[s] = v;
    }));
    if (myTok !== token) return;
    for (const hp of hd.ps) if (hp.inHand) E.reveal(g, hp.seat, picks[hp.seat]);
    say((w) => 'Revealed: ' + hd.ps.filter((hp) => hp.inHand).map((hp) => name(hp.seat, w) + ' ' + hp.cards[hp.revealed].v).join(', ') + '.');
    setBanner({ kind: 'text', text: '' });
    render();
    await fast();
    await bettingRound('Betting round 1', myTok);
    if (myTok !== token) return;
    if (E.contenders(g).length > 1) {
      await hitPhase(myTok);
      if (myTok !== token) return;
      await bettingRound('Betting round 2', myTok);
      if (myTok !== token) return;
    }
    const potNow = E.pot(g);
    showAll = E.contenders(g).length > 1;
    const r = E.settle(g);
    if (r.byFold) say((w) => nv(g.h.winners[0], w, 'win', 'wins') + ' ' + potNow + ' — everyone else folded.');
    else {
      say((w) => 'Showdown: ' + r.results.map((x) => name(x.seat, w) + ' ' + x.total).join(', ') + ' (target ' + g.h.target + ').');
      for (const s of Object.keys(r.awards)) say((w) => nv(+s, w, 'win', 'wins') + ' ' + r.awards[s] + ' 🪙.');
    }
    const out = E.endHand(g);
    for (const s of out) say((w) => '☠ ' + name(s, w) + (s === w ? ' are' : ' is') + ' out of chips and eliminated.');
    setBanner({ kind: 'done', awards: r.awards, byFold: r.byFold, winners: g.h.winners.slice(), over: g.over });
    potExtraVal = potNow; // keep showing the pot during the showdown
    render();
    potExtraVal = 0;
    await ask(bannerText(banner, me), [{ label: g.over ? 'See results' : 'Next hand', value: true, key: 'enter', primary: true }]);
  }

  function buildLayout() {
    keyHandler = null;
    revealAsking = false;
    DP.clear(app.main);
    els = {
      status: h('div', { class: 'dp-status' }),
      table: h('div', { class: 'hs-table' }),
      prompt: h('div', { class: 'hs-prompt' }),
      actions: h('div', { class: 'hs-actions' }),
    };
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, els.status, els.table, h('div', { class: 'dp-card hs-panel' }, els.prompt, els.actions), logWrap));
    log = DP.log(logWrap);
  }

  async function newGame(m) {
    mode = m;
    const myTok = ++token;
    banner = null; curTurn = null; showAll = false; potExtraVal = 0;
    let names;
    if (mode === 'net') {
      room.cancelAsks();
      seatIds = room.players.slice(0, SEATS).map((p) => p.id);
      names = seatIds.map((id, i) => room.players[i].name);
      names = names.concat(DP.botNames(SEATS - names.length));
      me = 0;
    } else {
      seatIds = []; me = 0;
      names = ['You'].concat(DP.botNames(4));
    }
    g = E.createGame(names);
    if (mode === 'net') g.players.forEach((p, i) => { p.human = i < seatIds.length; });
    buildLayout();
    say(() => 'Welcome to Hit, Stay. Get closest to the target number.');
    while (!g.over) {
      await playHand(myTok);
      if (myTok !== token) return;
    }
    const st = E.standings(g);
    const players = g.players.map((p) => ({ name: p.name, seat: p.seat, chips: p.chips, out: p.out, outHand: p.outHand }));
    const order = st.map((p) => p.seat);
    if (isHostNet()) room.push('*', 'result', { players, order });
    showFinal(players, order);
  }

  /** Result screen for whoever sits at `me` on this device. */
  function showFinal(players, order) {
    const st = order.map((s) => players[s]);
    const mine = players[me];
    const rank = order.indexOf(me) + 1;
    const topChips = st[0].chips;
    const win = !mine.out && mine.chips === topChips && !st[0].out;
    const lines = st.map((p, i) => (i + 1) + '. ' + (p.seat === me ? 'You' : DP.esc(p.name)) + ' — ' + (p.out ? 'eliminated (hand ' + p.outHand + ')' : p.chips + ' chips')).join('<br>');
    DP.showResult({
      win,
      title: win ? 'You top the table!' : mine.out ? 'Eliminated' : 'Not quite',
      html: '<p>' + (win ? 'You finished 1st with ' + mine.chips + ' chips.' : mine.out ? 'You ran out of chips in hand ' + mine.outHand + ' (#' + rank + ').' : 'You finished #' + rank + ' with ' + mine.chips + ' chips.') + '</p><p>' + lines + '</p>',
      onAgain: mode === 'net' ? netAgain : start,
    });
  }

  function netAgain() {
    if (room.role === 'host') newGame('net');
    else DP.toast('Waiting for the host to start the next game…');
  }

  function start() { return newGame('local'); }

  // ---------- Net client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(els.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => { g = v.g; me = v.me; showAll = v.showAll; potExtraVal = v.potExtra || 0; banner = v.banner; };
    const showBanner = () => {
      if (clientAsking) return;
      els.prompt.textContent = bannerText(banner, me);
      DP.clear(els.actions);
      if (banner && banner.kind === 'done') els.actions.appendChild(h('p', { class: 'dp-muted dp-small' }, banner.over ? 'Game over.' : 'Waiting for ' + room.hostName + ' to deal the next hand…'));
    };
    room.on('view', (v) => { apply(v); render(v.turn); showBanner(); });
    room.on('log', (m) => log.add(m));
    room.on('result', (r) => showFinal(r.players, r.order));
    room.on('cancel', () => {
      if (!clientAsking) return;
      clientAsking = false; revealAsking = false; keyHandler = null; pickResolve = null;
      render(curTurn); showBanner();
      DP.toast('Time ran out, a bot played that move for you.');
    });
    const handle = (fn) => async (v) => {
      apply(v); clientAsking = true;
      render(v.turn);
      const ans = await fn();
      clientAsking = false;
      showBanner();
      return ans;
    };
    room.onAsk('reveal', handle(humanReveal));
    room.onAsk('bet', handle(humanBet));
    room.onAsk('hit', handle(humanHit));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-hit-stay', min: 2, max: SEATS });
    if (!r) return start();
    room = r;
    room.onPeer && room.role === 'host' && room.onPeer((ev) => {
      if (!g || !log) return;
      if (ev.type === 'leave') say(() => (ev.name || 'A player') + ' lost connection. A bot covers their moves until they return.');
      else say(() => (ev.name || 'A player') + ' is back.');
    });
    if (room.role === 'host') newGame('net'); else netClient();
  })();
})();
