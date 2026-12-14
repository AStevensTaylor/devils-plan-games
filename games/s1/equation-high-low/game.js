(function () {
  'use strict';
  const { h } = DP;
  const E = window.EqHiLoEngine;

  const RULES = `
<p><b>Goal:</b> survive. Five players (you and 4 bots) start with <b>20 chips</b> each. Anyone who runs out of chips is eliminated. The game ends when only <b>3 players</b> are left, and you win if you are one of them.</p>
<h3>The cards</h3>
<ul>
<li><b>Number cards</b> 0–9 in four colours, from highest to lowest: <span class="eq-sw gold">gold</span>, <span class="eq-sw silver">silver</span>, <span class="eq-sw bronze">bronze</span>, <span class="eq-sw dirt">dirt</span>. There is exactly one card of each number and colour (40 cards).</li>
<li>Every player starts each hand with three <b>operator cards</b>: <b>+</b>, <b>−</b> and <b>÷</b>.</li>
<li>The deck also holds four <b>×</b> cards and four <b>√</b> cards. If you draw one, it is shown face up and you draw again until you get a number card.
  <ul><li><b>×</b> must replace one of your <b>+ − ÷</b> cards. You choose which one to throw away.</li>
  <li><b>√</b> is an extra card. You must place it directly in front of one of your numbers, and you may stack them (√√9).</li></ul></li>
</ul>
<h3>A hand</h3>
<ol>
<li><b>Ante:</b> everyone pays the ante: 1 chip in hands 1–5, 2 in hands 6–10, 3 in hands 11–15 and 4 in hands 16–20.</li>
<li><b>Deal:</b> each player gets one <b>hidden</b> number card, which only its owner can see, and then two <b>open</b> number cards.</li>
<li><b>Betting round 1</b>, poker style: check, bet/raise, call or fold.</li>
<li><b>Deal:</b> one more open number card each, so everyone ends with 4 numbers.</li>
<li><b>Betting round 2.</b></li>
<li><b>Declare and build:</b> everyone still in secretly chooses <b>High (20)</b> or <b>Low (1)</b> and builds one equation that uses <i>all</i> of their cards: 4 numbers, 3 operators and every √.</li>
<li><b>Showdown:</b> equations are revealed.
  <ul><li>If both sides were declared, the player closest to 20 among the High players takes half the pot (rounded up), and the closest to 1 among the Low players takes the rest.</li>
  <li>If everyone declared the same side, the closest player takes the whole pot.</li>
  <li>If everyone else folds, the last player in wins the pot without a showdown.</li></ul></li>
</ol>
<h3>Ties</h3>
<p>If two players are equally close to <b>20</b>, the one holding the <b>highest</b> number card wins, with colour breaking a tie between equal numbers. If two are equally close to <b>1</b>, the one holding the <b>lowest</b> number card wins (a dirt 0 is the lowest card in the game).</p>
<h3>Equations</h3>
<ul><li>Normal precedence applies: × and ÷ before + and −, worked left to right. There are no brackets.</li>
<li>Numbers are single digits and can't be joined together (1 and 2 can't make 12). √ applies only to the number directly after it.</li>
<li>Dividing by zero is not allowed. Results can be fractions or negative.</li></ul>
<h3>House rules (to fill gaps in the show's rules)</h3>
<ul>
<li><b>Player count:</b> 5 players instead of the show's full cast. The game ends when 3 players are left.</li>
<li><b>Deal structure:</b> the 1 hidden + 2 open, bet, 1 open, bet order above.</li>
<li><b>Bet sizes:</b> a bet or raise adds 2× or 5× the ante. Each betting round allows at most 3 raises.</li>
<li><b>Table cap (instead of side pots):</b> in each hand, nobody can put in more chips than the smallest stack at the table had when the hand started. A player who can't afford the full ante pays what they have.</li>
<li><b>× with no basic operator left:</b> the × is wasted and you simply draw again.</li>
<li><b>Odd chips</b> in a split pot go to the High winner.</li>
<li><b>No valid equation</b> (only possible with four zeros and a ÷): you lose the showdown. If nobody has a valid equation, the pot carries over to the next hand.</li>
<li><b>Time limit:</b> after hand 20, the lowest stacks are eliminated until 3 players remain. Equal stacks are decided by a coin flip.</li>
</ul>
<h3>Controls</h3>
<p>Use the buttons, or the keyboard on desktop. While betting: <b>C</b> check/call, <b>R</b> small raise, <b>B</b> big raise, <b>F</b> fold. While building: type <b>0–9</b>, <b>+ - / *</b> and <b>v</b> (√) to place cards, <b>Backspace</b> to undo, <b>H</b>/<b>L</b> to pick a side, and <b>Enter</b> to submit.</p>`;

  const app = DP.mount({ id: 's1-equation-high-low', rules: RULES });

  let G = null;           // engine state
  let token = 0;          // bumps on restart to cancel stale loops
  let reveal = null;      // pid -> {side, str, value, win}
  let ui = {};
  let keyHandler = null;
  let mode = 'local';     // 'local' | 'net'
  let room = null;        // DPNet room in net mode
  let seatIds = [];       // net host: DPNet player id per seat (null = bot, 'host' = this device)
  let me = 0;             // seat shown on this screen
  let asking = false;     // net client: an ask from the host is on screen
  const remote = (i) => mode === 'net' && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';
  const isHost = () => mode === 'net' && room.role === 'host';
  const PLAYERS = 5;

  const fmt = (v) => (v == null ? '✗' : Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : v.toFixed(3));
  const sideLabel = (s) => (s === 'high' ? 'High (20)' : 'Low (1)');
  const SUIT_LETTER = ['D', 'B', 'S', 'G'];

  function setKeys(fn) {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = fn;
    if (fn) document.addEventListener('keydown', fn);
  }

  function numCard(c, opts) {
    opts = opts || {};
    if (opts.back) return h('span', { class: 'eq-num back' + (opts.mini ? ' mini' : ''), 'aria-label': 'hidden card' }, '?');
    return h('span', {
      class: 'eq-num ' + E.SUITS[c.s] + (opts.mini ? ' mini' : '') + (opts.mine ? ' mine' : ''),
      title: E.cardLabel(c),
      'aria-label': E.cardLabel(c) + (opts.mine ? ', hidden from others' : ''),
    }, String(c.v), h('small', null, opts.mine ? '🔒' : SUIT_LETTER[c.s]));
  }
  const opChip = (op) => h('span', { class: 'eq-op' + (op === '*' ? ' special' : '') }, E.opSym(op));
  const rootChip = () => h('span', { class: 'eq-op special' }, '√');

  // ---------- layout ----------
  function build() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.table = h('div', { class: 'eq-table' });
    ui.actions = h('div', { class: 'eq-actions dp-card' });
    const logWrap = h('div');
    ui.log = DP.log(logWrap);
    app.main.appendChild(h('div', { class: 'dp-stack' }, ui.status, ui.table, ui.actions, logWrap));
  }

  function render() {
    if (!G) return;
    const mine = G.players[me];
    DP.clear(ui.status).append(
      h('span', { class: 'dp-pill' }, 'Hand ' + G.handNo + '/' + G.maxHands),
      h('span', { class: 'dp-pill' }, 'Ante ' + G.ante),
      h('span', { class: 'dp-pill accent' }, 'Pot ' + G.pot),
      h('span', { class: 'dp-pill', title: 'Max chips anyone can put in this hand' }, 'Cap ' + G.cap),
      h('span', { class: 'dp-pill ' + (mine.out ? 'bad' : 'good') }, 'You ' + mine.chips),
    );
    DP.clear(ui.table);
    const actor = G.phase === 'bet' ? E.toAct(G) : null;
    for (const p of G.players) {
      const rv = reveal && reveal[p.id];
      const cls = ['eq-seat', p.id === me ? 'me' : '', p.out ? 'out' : '', p.folded && !p.out ? 'folded' : '', actor === p.id ? 'acting' : '', rv && rv.win ? 'winner' : ''].join(' ');
      const badges = [];
      if (G.dealer === p.id && !p.out) badges.push(h('span', { class: 'eq-badge' }, 'D'));
      if (p.out) badges.push(h('span', { class: 'eq-badge bad' }, 'OUT'));
      else if (p.folded) badges.push(h('span', { class: 'eq-badge' }, 'folded'));
      else if (G.phase === 'bet' && p.bet > 0) badges.push(h('span', { class: 'eq-badge' }, 'bet ' + p.bet));
      const cards = h('div', { class: 'eq-cards' });
      if (p.hand && !p.out) {
        for (const c of p.hand.nums) {
          if (c.hidden && (p.id !== me || c.v == null) && !rv) cards.appendChild(numCard(null, { back: true, mini: true }));
          else cards.appendChild(numCard(c, { mini: true, mine: c.hidden && p.id === me }));
        }
        const ops = h('span', { class: 'eq-ops' }, p.hand.ops.map(opChip), DP.range(p.hand.roots).map(rootChip));
        cards.appendChild(ops);
      }
      const seat = h('div', { class: cls },
        h('div', { class: 'eq-seat-head' },
          h('strong', null, p.name + (mode === 'net' && p.id === me ? ' (you)' : '')), badges,
          h('span', { class: 'dp-grow' }),
          h('span', { class: 'eq-chips' }, '🪙 ' + p.chips)),
        cards,
        rv ? h('div', { class: 'eq-reveal dp-mono' },
          h('span', { class: 'eq-badge ' + rv.side }, rv.side === 'high' ? '▲ 20' : '▼ 1'), ' ',
          rv.str ? rv.str + ' = ' + fmt(rv.value) : 'no valid equation',
          rv.win ? ' 🏆' : '') : null);
      ui.table.appendChild(seat);
    }
    if (isHost()) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  /** Everything seat i may see: no deck, RNG, bot estimates or personalities, and no other player's hidden card before the showdown. */
  function viewFor(i) {
    const players = G.players.map((p) => ({
      id: p.id, name: p.name, human: p.human, chips: p.chips, out: p.out, folded: p.folded,
      bet: p.bet, contrib: p.contrib, pendingX: p.id === i ? p.pendingX : 0,
      hand: p.hand ? {
        nums: p.hand.nums.map((c) => (c.hidden && p.id !== i && !(reveal && reveal[p.id]) ? { hidden: true } : { v: c.v, s: c.s, hidden: c.hidden })),
        ops: p.hand.ops.slice(), roots: p.hand.roots,
      } : null,
    }));
    const s = {
      players, handNo: G.handNo, maxHands: G.maxHands, survivors: G.survivors, dealer: G.dealer, pot: G.pot, carry: G.carry,
      ante: G.ante, cap: G.cap, phase: G.phase, street: G.street, over: G.over, total: G.total,
      round: G.round ? JSON.parse(JSON.stringify(G.round)) : null,
    };
    return { s, reveal: reveal ? JSON.parse(JSON.stringify(reveal)) : null, me: i };
  }

  function log(msg) { ui.log.add(msg); if (isHost()) room.push('*', 'log', String(msg)); }
  const name = (pid) => G.players[pid].name;

  // ---------- event narration ----------
  async function narrate(events, my) {
    for (const ev of events) {
      if (ev.type === 'ante') { log(`— Hand ${G.handNo}: ante ${ev.amount}, table cap ${ev.cap}.`); log('Dealt 1 hidden + 2 open number cards to each player.'); }
      else if (ev.type === 'root') log(`${name(ev.pid)} drew a √ card.`);
      else if (ev.type === 'times' && !G.players[ev.pid].human) { /* discard event follows */ }
      else if (ev.type === 'times') log(mode === 'net' ? `${name(ev.pid)} drew a × card!` : 'You drew a × card!');
      else if (ev.type === 'discard') log(`${name(ev.pid)} drew × and threw away ${E.opSym(ev.op)}.`);
      else if (ev.type === 'timesWasted') log(`${name(ev.pid)} drew × but has no basic operator left to swap.`);
    }
    render();
    // Every human with a pending × picks the operator to discard (remote players in parallel).
    await Promise.all(G.players.filter((p) => p.human && p.pendingX > 0).map(async (p) => {
      while (p.pendingX > 0 && G === my) {
        let op;
        if (remote(p.id)) op = await room.ask(seatIds[p.id], 'discard', viewFor(p.id), { fallback: () => E.botDiscardChoice(G, p.id) });
        else op = await chooseDiscard(p.hand);
        if (G !== my) return;
        if (!E.resolveDiscard(G, p.id, op)) {
          op = E.botDiscardChoice(G, p.id);
          if (!E.resolveDiscard(G, p.id, op)) { p.pendingX = 0; break; }
        }
        log(mode === 'net' ? `${p.name} threw away ${E.opSym(op)} for ×.` : `You threw away ${E.opSym(op)} for ×.`);
        render();
      }
    }));
  }

  async function chooseDiscard(hand) {
    const opts = hand.ops.filter((o) => o !== '*');
    const labels = opts.map((o) => 'Discard ' + E.opSym(o));
    const pick = await DP.choose('You drew ×', labels, '<p>A × card replaces one of your basic operators. Which do you throw away?</p>');
    return opts[labels.indexOf(pick)];
  }

  function describe(ev) {
    const n = name(ev.pid); const s = ev.pid === 0 && mode !== 'net' ? '' : 's';
    if (ev.type === 'fold') return `${n} fold${s}.`;
    if (ev.type === 'check') return `${n} check${s}.`;
    if (ev.type === 'call') return `${n} call${s} ${ev.amount}.`;
    if (ev.type === 'raise') return `${n} raise${s} to ${ev.to} (+${ev.amount}).`;
    return '';
  }

  // ---------- human betting ----------
  function humanBet() {
    return new Promise((resolve) => {
      const L = E.legal(G, me);
      const done = (a) => { setKeys(null); DP.clear(ui.actions); resolve(a); };
      const btns = [];
      const ccBtn = L.canCheck
        ? h('button', { class: 'dp-btn', onclick: () => done({ type: 'check' }) }, 'Check')
        : h('button', { class: 'dp-btn', onclick: () => done({ type: 'call' }) }, 'Call ' + L.callAmt);
      btns.push(ccBtn);
      const raiseBtns = L.raises.map((to, i) => h('button', { class: 'dp-btn primary', onclick: () => done({ type: 'raise', to }) },
        (G.round.currentBet === 0 ? 'Bet ' : 'Raise to ') + to + (to === G.cap - (G.players[me].contrib - G.players[me].bet) ? ' (cap)' : '')));
      btns.push(...raiseBtns);
      btns.push(h('button', { class: 'dp-btn ghost', onclick: () => done({ type: 'fold' }) }, 'Fold'));
      DP.clear(ui.actions).append(
        h('div', { class: 'dp-small dp-muted' }, `Your turn: betting round ${G.street}. Pot ${G.pot}. ` + (L.canCheck ? 'No bet to call.' : `${L.callAmt} to call.`)),
        h('div', { class: 'dp-row eq-btnrow' }, btns));
      setKeys((e) => {
        if (document.querySelector('.dp-modal-backdrop')) return;
        const k = e.key.toLowerCase();
        if (k === 'c') done(L.canCheck ? { type: 'check' } : { type: 'call' });
        else if (k === 'f') done({ type: 'fold' });
        else if (k === 'r' && L.raises.length) done({ type: 'raise', to: L.raises[0] });
        else if (k === 'b' && L.raises.length) done({ type: 'raise', to: L.raises[L.raises.length - 1] });
      });
    });
  }

  // ---------- human equation builder ----------
  function humanBuild() {
    return new Promise((resolve) => {
      const hand = G.players[me].hand;
      const pieces = [];
      hand.nums.forEach((c) => pieces.push({ kind: 'n', tok: { t: 'n', v: c.v, s: c.s }, card: c }));
      hand.ops.forEach((op) => pieces.push({ kind: 'op', tok: { t: 'op', op } }));
      for (let i = 0; i < hand.roots; i++) pieces.push({ kind: 'r', tok: { t: 'r' } });
      const placed = []; // indices into pieces
      const sol = E.solve(hand.nums, hand.ops, hand.roots);
      const impossible = !sol.high && !sol.low;
      let side = null;

      const finish = (res) => { setKeys(null); DP.clear(ui.actions); resolve(res); };
      const place = (i) => { if (!placed.includes(i)) { placed.push(i); draw(); } };
      const unplace = (pos) => { placed.splice(pos, 1); draw(); };
      const tokens = () => placed.map((i) => pieces[i].tok);
      const complete = () => placed.length === pieces.length;

      function pieceEl(p) {
        if (p.kind === 'n') return numCard(p.card, { mine: false });
        return h('span', { class: 'eq-op big' + (p.kind !== 'op' || p.tok.op === '*' ? ' special' : '') }, p.kind === 'r' ? '√' : E.opSym(p.tok.op));
      }

      function draw() {
        const toks = tokens();
        const val = toks.length ? E.evalTokens(toks) : null;
        const ok = complete() && val != null && side;
        const tray = h('div', { class: 'eq-tray' }, pieces.map((p, i) => h('button', {
          class: 'eq-piece', disabled: placed.includes(i), 'aria-label': 'Place ' + (p.kind === 'n' ? E.cardLabel(p.card) : p.kind === 'r' ? 'square root' : E.opSym(p.tok.op)),
          onclick: () => place(i),
        }, pieceEl(p))));
        const line = h('div', { class: 'eq-line', 'aria-label': 'Your equation (tap a card to remove it)' },
          placed.length ? placed.map((pi, pos) => h('button', { class: 'eq-piece placed', onclick: () => unplace(pos), 'aria-label': 'Remove' }, pieceEl(pieces[pi])))
            : h('span', { class: 'dp-muted dp-small' }, 'Tap cards below to build your equation…'));
        let valText = '';
        if (!toks.length) valText = '';
        else if (val == null) valText = complete() ? 'Invalid (division by zero?)' : '…';
        else valText = '= ' + fmt(val) + (side ? `  ·  ${fmt(Math.abs(val - E.TARGET[side]))} from ${E.TARGET[side]}` : '');
        const sideBtn = (sd) => h('button', { class: 'dp-btn' + (side === sd ? ' primary' : ''), 'aria-pressed': String(side === sd), onclick: () => { side = sd; draw(); } },
          sd === 'high' ? '▲ High (20)' : '▼ Low (1)');
        DP.clear(ui.actions).append(
          h('div', { class: 'dp-small dp-muted' }, 'Declare a side and use ALL your cards. ' + (mode === 'net' ? 'Everyone else is doing the same in secret.' : 'Bots are doing the same in secret.')),
          h('div', { class: 'dp-row eq-btnrow' }, sideBtn('high'), sideBtn('low')),
          line,
          h('div', { class: 'eq-value dp-mono' }, valText || ' '),
          tray,
          h('div', { class: 'dp-row eq-btnrow' },
            h('button', { class: 'dp-btn', onclick: () => { placed.length = 0; draw(); }, disabled: !placed.length }, 'Clear'),
            h('button', { class: 'dp-btn', onclick: () => { placed.pop(); draw(); }, disabled: !placed.length }, 'Undo'),
            impossible ? h('button', { class: 'dp-btn', onclick: () => finish({ side: side || 'high', tokens: null }) }, 'No valid equation') : null,
            h('button', { class: 'dp-btn primary', disabled: !ok, onclick: () => finish({ side, tokens: toks }) }, 'Submit')),
          !side ? h('div', { class: 'dp-small dp-muted' }, 'Pick High or Low to enable Submit.') : '');
      }

      setKeys((e) => {
        if (document.querySelector('.dp-modal-backdrop')) return;
        const k = e.key;
        let idx = -1;
        if (/^[0-9]$/.test(k)) idx = pieces.findIndex((p, i) => p.kind === 'n' && p.card.v === +k && !placed.includes(i));
        else if ('+-/*'.includes(k) && k.length === 1) idx = pieces.findIndex((p, i) => p.kind === 'op' && p.tok.op === k && !placed.includes(i));
        else if (k === 'v' || k === 'V') idx = pieces.findIndex((p, i) => p.kind === 'r' && !placed.includes(i));
        else if (k === 'Backspace') { e.preventDefault(); if (placed.length) { placed.pop(); draw(); } return; }
        else if (k === 'h' || k === 'H') { side = 'high'; draw(); return; }
        else if (k === 'l' || k === 'L') { side = 'low'; draw(); return; }
        else if (k === 'Enter') {
          const toks = tokens();
          if (complete() && side && E.evalTokens(toks) != null) { e.preventDefault(); finish({ side, tokens: toks }); }
          return;
        }
        if (idx >= 0) { e.preventDefault(); place(idx); }
      });
      draw();
    });
  }

  function waitNext(label) {
    return new Promise((resolve) => {
      const go = () => { setKeys(null); DP.clear(ui.actions); resolve(); };
      const b = h('button', { class: 'dp-btn primary block', onclick: go }, label);
      DP.clear(ui.actions).append(b);
      b.focus();
      setKeys((e) => { if (e.key === 'Enter' || e.key === ' ') { if (document.activeElement !== b) { e.preventDefault(); go(); } } });
    });
  }

  function waitingMsg(text) {
    DP.clear(ui.actions).append(h('div', { class: 'dp-muted dp-small eq-wait' }, text));
  }

  // ---------- main loop ----------
  async function playHand(my) {
    reveal = null;
    const evs = E.startHand(G);
    render();
    await narrate(evs, my);
    for (;;) {
      if (G !== my) return;
      while (!E.bettingOver(G)) {
        const pid = E.toAct(G);
        render();
        let a;
        if (remote(pid)) {
          waitingMsg(`${name(pid)} is thinking…`);
          a = await room.ask(seatIds[pid], 'bet', viewFor(pid), { fallback: () => E.botAction(G, pid) });
        } else if (G.players[pid].human) a = await humanBet();
        else {
          waitingMsg(`${name(pid)} is thinking…`);
          const humansIn = mode === 'net' ? G.players.some((p) => p.human && !p.folded) : !G.players[0].folded;
          await DP.sleep(humansIn ? 750 : 350);
          a = E.botAction(G, pid);
        }
        if (G !== my) return;
        let r = a && typeof a === 'object' && typeof a.type === 'string' ? E.act(G, pid, a) : { ok: false, err: 'bad action' };
        if (!r.ok && remote(pid)) r = E.act(G, pid, E.botAction(G, pid));
        if (!r.ok) { DP.toast('Illegal move: ' + r.err); continue; }
        log((pid === me && mode !== 'net' ? '🫵 ' : '') + describe(r.event));
        render();
      }
      const street = G.street;
      const more = E.advance(G);
      if (G.phase === 'bet' && street === 1) {
        log('Dealt one more open card to each player.');
        await DP.sleep(400);
        await narrate(more, my);
        if (G !== my) return;
        continue;
      }
      break;
    }
    render();
    if (G.phase === 'uncontested') {
      const r = E.finishUncontested(G);
      log(`${name(r.winner)} wins the pot of ${r.amount} uncontested.`);
    } else {
      const decls = {};
      if (mode === 'net') {
        // Simultaneous secret declarations: ask every human at once, reveal only when all are in.
        const builders = E.inHand(G).filter((p) => p.human);
        const localIn = builders.some((p) => !remote(p.id));
        if (!localIn) waitingMsg('Waiting for everyone to finish their equations…');
        await Promise.all(builders.map(async (p) => {
          if (remote(p.id)) {
            const d = await room.ask(seatIds[p.id], 'build', viewFor(p.id), { fallback: () => E.botDeclare(G, p.id) });
            if (G !== my) return;
            decls[p.id] = cleanDecl(d, p.id);
          } else {
            decls[p.id] = await humanBuild();
            if (G === my && builders.length > 1) waitingMsg('Waiting for everyone to finish their equations…');
          }
        }));
        if (G !== my) return;
      } else if (!G.players[0].folded) {
        decls[0] = await humanBuild();
        if (G !== my) return;
      }
      waitingMsg('Revealing…');
      for (const p of E.inHand(G)) if (!p.human) decls[p.id] = E.botDeclare(G, p.id);
      const potBefore = G.pot;
      const sd = E.showdown(G, decls);
      reveal = {};
      for (const e of sd.entries) {
        reveal[e.pid] = {
          side: e.side,
          str: e.value == null ? null : E.tokensToString(e.tokens),
          value: e.value,
          win: e.pid === sd.result.highWinner || e.pid === sd.result.lowWinner,
        };
      }
      log(`Showdown for a pot of ${potBefore}:`);
      for (const e of sd.entries) {
        await DP.sleep(350);
        log(`${name(e.pid)} (${sideLabel(e.side)}): ${e.value == null ? 'no valid equation' : E.tokensToString(e.tokens) + ' = ' + fmt(e.value)}`);
      }
      const r = sd.result;
      for (const [pid, amt] of Object.entries(r.payouts)) {
        const sideWon = +pid === r.highWinner && +pid === r.lowWinner ? '' : +pid === r.highWinner ? ' (High)' : ' (Low)';
        log(`🏆 ${name(+pid)} wins ${amt}${sideWon}.`);
      }
      if (r.carry) log(`No valid equations: ${r.carry} chips carry over to the next hand.`);
    }
    render();
    if (G !== my) return;
    const eh = E.endHand(G);
    for (const id of eh.eliminated) log(`💀 ${name(id)} is out of chips and eliminated.`);
    for (const id of eh.finalCut) log(`⌛ Time limit: ${name(id)} (${G.players[id].chips} chips) is eliminated.`);
    render();
    return eh;
  }

  async function run(my) {
    for (;;) {
      const eh = await playHand(my);
      if (G !== my || !eh) return;
      if (eh.over) break;
      await waitNext(G.handNo >= G.maxHands ? 'Final results' : 'Next hand →');
      if (G !== my) return;
    }
    if (mode === 'net') {
      await DP.sleep(600);
      if (G !== my) return;
      const res = netResultData();
      room.push('*', 'result', res);
      return showNetResult(res);
    }
    const me = G.players[0];
    const survivors = E.alive(G).map((p) => `${p.name} (${p.chips})`).join(', ');
    await DP.sleep(600);
    if (G !== my) return;
    DP.showResult({
      win: !me.out,
      title: me.out ? 'Eliminated' : 'You survived!',
      text: (me.out ? `You were eliminated in hand ${G.handNo}. ` : `You made the final ${E.alive(G).length} with ${me.chips} chips. `) + 'Survivors: ' + survivors + '.',
      onAgain: start,
    });
  }

  function start() {
    token++;
    setKeys(null);
    reveal = null;
    build();
    G = E.createGame(['You', ...DP.botNames(4)]);
    G.token = token;
    render();
    log('New game: 5 players, 20 chips each. Last 3 standing survive.');
    run(G);
  }

  // ---------- network play ----------
  /** Sanitise a remote declaration; anything malformed falls back to the bot's equation. */
  function cleanDecl(d, pid) {
    if (!d || typeof d !== 'object' || (d.side !== 'high' && d.side !== 'low')) return E.botDeclare(G, pid);
    let tokens = null;
    if (Array.isArray(d.tokens) && d.tokens.length <= 40) {
      tokens = d.tokens.map((t) => {
        if (!t || typeof t !== 'object') return null;
        if (t.t === 'n' && Number.isInteger(t.v) && Number.isInteger(t.s)) return { t: 'n', v: t.v, s: t.s };
        if (t.t === 'op' && ['+', '-', '/', '*'].includes(t.op)) return { t: 'op', op: t.op };
        if (t.t === 'r') return { t: 'r' };
        return null;
      });
      if (tokens.includes(null)) tokens = null;
    }
    return { side: d.side, tokens };
  }

  function newNetGame() {
    mode = 'net';
    token++;
    setKeys(null);
    reveal = null;
    build();
    const humans = room.players.slice(0, PLAYERS);
    seatIds = DP.range(PLAYERS).map((i) => (humans[i] ? humans[i].id : null));
    const names = humans.map((p) => p.name).concat(DP.botNames(PLAYERS - humans.length));
    me = 0;
    G = E.createGame(names);
    G.players.forEach((p, i) => { p.human = !!seatIds[i]; });
    G.token = token;
    render();
    log(`New game: ${humans.length} players + ${PLAYERS - humans.length} bots, 20 chips each. Last 3 standing survive.`);
    run(G);
  }

  function netResultData() {
    return {
      outs: G.players.map((p) => p.out),
      handNo: G.handNo,
      survivors: E.alive(G).map((p) => `${p.name} (${p.chips})`).join(', '),
      count: E.alive(G).length,
      chips: G.players.map((p) => p.chips),
    };
  }

  function showNetResult(res) {
    const out = res.outs[me];
    DP.showResult({
      win: !out,
      title: out ? 'Eliminated' : 'You survived!',
      text: (out ? 'You were eliminated. ' : `You made the final ${res.count} with ${res.chips[me]} chips. `) + 'Survivors: ' + res.survivors + '.',
      onAgain: netAgain,
    });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  /** Client: what to show in the action area while no ask is pending. */
  function clientIdle() {
    if (asking || !ui.actions) return;
    if (!G) return DPNet.waiting(ui.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    let text = 'Waiting…';
    const mine = G.players[me];
    if (G.phase === 'over') text = 'Game over.';
    else if (G.phase === 'bet' && E.toAct(G) != null) text = `Waiting for ${G.players[E.toAct(G)].name}…`;
    else if (G.phase === 'declare') text = mine.folded ? 'Waiting for the showdown…' : 'Waiting for everyone to finish their equations…';
    else if (G.phase === 'handover') text = `Waiting for ${room.hostName} to deal the next hand…`;
    if (mine.out && G.phase !== 'over') text = 'You are out of chips. Watching: ' + text;
    waitingMsg(text);
  }

  function netClient() {
    mode = 'net';
    build();
    clientIdle();
    const apply = (v) => { G = v.s; reveal = v.reveal; me = v.me; };
    room.on('view', (v) => { apply(v); render(); clientIdle(); });
    room.on('log', (m) => ui.log.add(m));
    room.on('result', (res) => showNetResult(res));
    room.on('cancel', () => { asking = false; setKeys(null); DP.clear(ui.actions); if (G) render(); clientIdle(); });
    const answer = (fn) => async (v) => {
      apply(v); render();
      asking = true;
      try { return await fn(); } finally { asking = false; clientIdle(); }
    };
    room.onAsk('bet', answer(humanBet));
    room.onAsk('build', answer(humanBuild));
    room.onAsk('discard', answer(() => chooseDiscard(G.players[me].hand)));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-equation-high-low', min: 2, max: PLAYERS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') {
      room.onPeer((e) => { if (G) log(`${e.name} ${e.type === 'leave' ? 'lost connection (a bot will play for them if needed)' : 'reconnected'}.`); });
      newNetGame();
    } else netClient();
  })();
})();
