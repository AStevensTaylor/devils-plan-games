(function () {
  'use strict';
  const { h } = DP;
  const E = window.QTEngine;
  const SUIT = ['♥', '♠'];

  const RULES = `
<p><b>Goal:</b> be the first to name your rival's <b>entire secret hand of 8 cards</b> exactly. Win the sealed-bid auctions to ask questions that must be answered truthfully, and then win one more to make the guess.</p>
<h3>Setup</h3>
<ul>
<li>Each player has their own deck of <b>18 cards</b>: the numbers <b>1–9</b> in <b>Red ♥</b> and <b>Blue ♠</b>.</li>
<li>Each player secretly picks <b>8</b> of them, or deals 8 at random. The hand is always laid out in sorted order in <b>slots 1–8</b>, with the lowest number first. When the numbers are equal, <b>Red comes before Blue</b>. So the secret is simply <i>which 8 cards</i> you hold.</li>
<li>Each player starts with <b>${E.START_TOKENS} tokens</b>.</li>
</ul>
<h3>Each round</h3>
<ol>
<li><b>Income:</b> from round 2 on, each player gains <b>1 token</b>.</li>
<li><b>Sealed bid:</b> both players secretly bid from 0 up to all of their tokens. The <b>higher bid wins</b> the round. <b>Only the winner pays</b>, and the paid tokens go to the bank. The bids are never shown; only the winner is announced.</li>
<li><b>Ties</b> go to the player holding the <b>initiative</b>. The initiative always belongs to whoever <b>lost the previous auction</b> (a coin flip decides it for round 1). The status bar shows who holds it.</li>
<li><b>The winner acts:</b> they either <b>ask one question</b> about the rival's hand or <b>make the guess</b>.</li>
</ol>
<h3>Questions (answered truthfully; both players hear the answer)</h3>
<ul>
<li>What <b>number</b> is in slot N?</li>
<li>What <b>colour</b> is slot N?</li>
<li>What is the <b>sum</b> of slots A through B?</li>
<li>How many cards of <b>number X</b> do you hold? (0, 1 or 2)</li>
<li>How many cards are <b>X or higher</b>?</li>
<li>How many <b>Red</b> cards do you hold?</li>
<li>How many <b>even</b> numbers do you hold?</li>
</ul>
<h3>The guess</h3>
<ul>
<li>Name all 8 cards. If every card is right, <b>you win</b>. If any card is wrong, <b>you lose immediately</b>.</li>
</ul>
<h3>Hidden tokens</h3>
<ul>
<li>You always know your own token count, but your rival's is secret. It is announced publicly when a player <b>drops to 5 or fewer</b>, and again when they <b>rise above 5</b>. The status bar shows each rival as "&gt;5" or "≤5".</li>
</ul>
<h3>End of the game</h3>
<ul>
<li>The game ends when someone guesses, whether right or wrong.</li>
<li>If nobody has guessed after <b>${E.MAX_ROUNDS} rounds</b>, both players make a <b>final guess at the same time</b>. If exactly one is right, that player wins. Otherwise the player with more tokens left wins, and equal tokens make it a draw.</li>
</ul>
<h3>Deduction helper (optional)</h3>
<p>When the helper is on, each face-down slot shows the numbers and colours that are still possible given all the answers so far, along with how many complete hands remain. The helper uses only public answers.</p>
<h3>House rules (to fill gaps in the show's rules)</h3>
<ul>
<li>The deck (1–9 in two colours), the sorted layout and the question menu above.</li>
<li>The +1 token income per round, paying bids to the bank and the initiative tie-break.</li>
<li>A wrong guess loses the game on the spot.</li>
<li>The ${E.MAX_ROUNDS}-round limit and the final showdown.</li>
<li>Modes: you against an AI rival, local pass-and-play on one device, or two players on their own devices (Host / Join with code). Online, each device sees only its own hand and token count; sealed bids are never sent to the other device.</li>
</ul>`;

  const app = DP.mount({ id: 's2-question-and-truth', rules: RULES });

  let gen = 0;          // bumps on restart to abandon stale async loops
  let G = null;         // engine state
  let mode = 'ai';      // 'ai' | 'pnp' | 'net'
  let me = 0;           // seat shown as "you" on this screen (always 0 outside net play)
  let room = null;      // DPNet room in net mode
  let seatIds = [null, null]; // net: DPNet player id per seat ('host' = this device on the host)
  let gameNo = 0;       // net: bumps per game so clients reset their caches
  const solo = () => mode === 'ai' || mode === 'net'; // one viewer per screen ("You" wording)
  const isHost = () => mode === 'net' && room && room.role === 'host';
  const remote = (i) => isHost() && seatIds[i] !== 'host';
  let ui = null;        // { panel: fn -> Node, helper: bool, reveal: bool }
  let logger = null;
  let keyHandler = null;
  let helperOn = true;

  document.addEventListener('keydown', (e) => { if (keyHandler && !document.querySelector('.dp-modal-backdrop')) keyHandler(e); });

  // ---------- small view helpers ----------
  function cardEl(id, slot, extra) {
    return h('div', { class: 'qt-card ' + (E.col(id) ? 'blue' : 'red') + (extra ? ' ' + extra : '') },
      slot != null ? h('span', { class: 'qt-slot' }, slot + 1) : null,
      String(E.num(id)), h('small', null, SUIT[E.col(id)]));
  }
  function handRow(hand) { return h('div', { class: 'qt-hand' }, hand.map((id, i) => cardEl(id, i))); }
  function hintRow(cands) {
    const sets = E.slotPossibilities(cands);
    return h('div', { class: 'qt-hand' }, sets.map((set, i) => {
      const ids = Array.from(set);
      const nums = ids.map(E.num);
      const lo = Math.min(...nums), hi = Math.max(...nums);
      const hasR = ids.some((x) => E.col(x) === 0), hasB = ids.some((x) => E.col(x) === 1);
      if (ids.length === 1) return cardEl(ids[0], i);
      return h('div', { class: 'qt-card back', title: 'Slot ' + (i + 1) },
        h('span', { class: 'qt-slot' }, i + 1),
        h('span', { class: 'qt-hint' }, lo === hi ? String(lo) : lo + '–' + hi),
        h('span', { class: 'qt-dots' }, hasR ? h('span', { class: 'qt-dot r' }) : null, hasB ? h('span', { class: 'qt-dot b' }) : null));
    }));
  }
  function backRow() {
    return h('div', { class: 'qt-hand' }, Array.from({ length: E.HAND }, (_, i) =>
      h('div', { class: 'qt-card back' }, h('span', { class: 'qt-slot' }, i + 1), '?')));
  }
  function clueList(clues, label) {
    return h('details', { class: 'qt-clues' },
      h('summary', null, label + ' (' + clues.length + ')'),
      clues.length ? h('ol', null, clues.map((c) => h('li', null, E.describeQ(c.q) + ' → ', h('b', null, E.describeA(c.q, c.a)))))
        : h('div', { class: 'dp-muted' }, 'None yet.'));
  }
  const nm = (i) => G.players[i].name;
  const tokPill = (i) => G.players[i].low ? '≤5' : '>5';

  // ---------- main render ----------
  function render() {
    if (!G) return;
    if (isHost()) pushViews();
    const m = DP.clear(app.main);
    const wrap = h('div', { class: 'dp-stack' });
    m.appendChild(wrap);
    if (ui && ui.setup) { wrap.appendChild(h('div', { class: 'dp-card' }, ui.panel ? ui.panel() : null)); return; }
    const p0 = G.players[0], p1 = G.players[1];
    const roundTxt = G.round > G.maxRounds ? 'Final guess' : 'Round ' + Math.max(1, G.round) + '/' + G.maxRounds;
    const status = h('div', { class: 'dp-status' },
      h('span', { class: 'dp-pill accent' }, roundTxt),
      solo()
        ? [h('span', { class: 'dp-pill' }, '🪙 You' + (mode === 'net' ? ' (' + G.players[me].name + ')' : '') + ': ' + G.players[me].tokens), h('span', { class: 'dp-pill' }, '🪙 ' + G.players[1 - me].name + ': ' + tokPill(1 - me))]
        : [h('span', { class: 'dp-pill' }, '🪙 ' + p0.name + ': ' + tokPill(0)), h('span', { class: 'dp-pill' }, '🪙 ' + p1.name + ': ' + tokPill(1))],
      h('span', { class: 'dp-pill', title: 'Ties go to this player' }, '⚖ Ties: ' + (solo() && G.initiative === me ? 'You' : nm(G.initiative))));
    wrap.appendChild(status);

    const reveal = ui && ui.reveal;
    if (solo()) {
      const mine = G.players[me], them = G.players[1 - me];
      wrap.appendChild(oppPanel(me, reveal));
      wrap.appendChild(h('div', { class: 'dp-card qt-panel' },
        h('h3', null, mode === 'net' ? 'Your hand (you are ' + mine.name + ')' : 'Your hand', h('span', { class: 'dp-small dp-muted' }, them.name + ' has ' + them.know.cands.length.toLocaleString() + ' possible hands left')),
        handRow(mine.hand), clueList(them.clues, them.name + "'s clues about you")));
    } else {
      wrap.appendChild(oppPanel(0, reveal));
      wrap.appendChild(oppPanel(1, reveal));
    }
    const action = h('div', { class: 'dp-card' }, ui && ui.panel ? ui.panel() : h('div', { class: 'dp-muted' }, '…'));
    wrap.appendChild(action);
    wrap.appendChild(h('div', { class: 'dp-row' },
      h('label', { class: 'qt-toggle' }, h('input', { type: 'checkbox', checked: helperOn, onchange: (e) => { helperOn = e.target.checked; render(); } }), 'Deduction helper'),
      h('span', { class: 'dp-grow' }),
      mode === 'net' && !isHost() ? null :
        h('button', { class: 'dp-btn ghost', onclick: async () => { if (await DP.confirm('Restart?', '<p>Abandon this game and start over?</p>')) restart(); } }, 'Restart')));
    wrap.appendChild(logger.el);
    logger.el.scrollTop = logger.el.scrollHeight;
  }
  function restart() { if (mode === 'net') netAgain(); else start(); }

  // Panel: what player `viewer` knows about the opponent's hand.
  function oppPanel(viewer, reveal) {
    const me = G.players[viewer], opp = G.players[1 - viewer];
    const title = solo() ? opp.name + "'s hand" : opp.name + "'s hand (as " + me.name + ' sees it)';
    const n = me.know.cands.length;
    let row;
    if (reveal) row = handRow(opp.hand);
    else if (helperOn) row = hintRow(me.know.cands);
    else row = backRow();
    return h('div', { class: 'dp-card qt-panel' },
      h('h3', null, title, helperOn && !reveal ? h('span', { class: 'dp-small dp-muted' }, n.toLocaleString() + ' possible hand' + (n === 1 ? '' : 's')) : null),
      row, clueList(me.clues, (solo() ? 'Your' : me.name + "'s") + ' clues'));
  }

  function setPanel(fn, keys) { ui.panel = fn; keyHandler = keys || null; render(); }

  // ---------- pass-and-play privacy screen ----------
  function handoff(i, what) {
    return new Promise((resolve) => {
      setPanel(() => h('div', { class: 'dp-stack' },
        h('div', { class: 'qt-big' }, '🔒 Pass the device to ' + nm(i)),
        h('div', { class: 'dp-muted dp-center' }, nm(1 - i) + ', look away. ' + what),
        h('button', { class: 'dp-btn primary block', onclick: () => resolve() }, "I'm " + nm(i) + ' — show me')),
      (e) => { if (e.key === 'Enter') { e.preventDefault(); resolve(); } });
    });
  }

  // ---------- hand selection ----------
  function chooseHand(i) {
    return new Promise((resolve) => {
      let sel = new Set();
      const panel = () => h('div', { class: 'dp-stack' },
        h('div', null, h('b', null, (solo() ? 'Choose your secret hand' : nm(i) + ', choose your secret hand')),
          h('div', { class: 'dp-small dp-muted' }, 'Pick 8 of your 18 cards. They will be sorted into slots 1–8 automatically.')),
        h('div', { class: 'qt-picker' }, Array.from({ length: E.NCARDS }, (_, id) => {
          const b = h('button', { class: 'qt-card ' + (E.col(id) ? 'blue' : 'red') + (sel.has(id) ? ' on' : (sel.size >= E.HAND ? ' dim' : '')),
            'aria-pressed': sel.has(id) ? 'true' : 'false', 'aria-label': E.cardName(id),
            onclick: () => { if (sel.has(id)) sel.delete(id); else if (sel.size < E.HAND) sel.add(id); render(); } },
          String(E.num(id)), h('small', null, SUIT[E.col(id)]));
          return b;
        })),
        sel.size ? handRow(E.sortHand(Array.from(sel))) : null,
        h('div', { class: 'dp-row' },
          h('span', { class: 'dp-pill' }, sel.size + '/' + E.HAND),
          h('span', { class: 'dp-grow' }),
          h('button', { class: 'dp-btn', onclick: () => { sel = new Set(E.randomHand()); render(); } }, '🎲 Random'),
          h('button', { class: 'dp-btn primary', disabled: sel.size !== E.HAND, onclick: () => resolve(E.sortHand(Array.from(sel))) }, 'Lock in')));
      setPanel(panel, (e) => { if (e.key === 'Enter' && sel.size === E.HAND) { e.preventDefault(); resolve(E.sortHand(Array.from(sel))); } });
    });
  }

  // ---------- bidding ----------
  function askBid(i) {
    return new Promise((resolve) => {
      const p = G.players[i];
      let bid = Math.min(p.tokens, 1);
      const setBid = (v) => { bid = DP.clamp(v, 0, p.tokens); render(); };
      const panel = () => h('div', { class: 'dp-stack' },
        mode === 'pnp' ? h('div', null, h('div', { class: 'dp-small dp-muted' }, nm(i) + "'s secret hand"), handRow(p.hand)) : null,
        h('div', { class: 'dp-center' }, h('b', null, (solo() ? 'Your' : nm(i) + "'s") + ' sealed bid'), ' ', h('span', { class: 'dp-pill' }, '🪙 ' + p.tokens + ' tokens')),
        h('div', { class: 'qt-bid' },
          h('button', { class: 'dp-btn', 'aria-label': 'Lower bid', disabled: bid <= 0, onclick: () => setBid(bid - 1) }, '−'),
          h('span', { class: 'qt-bidval', 'aria-live': 'polite' }, String(bid)),
          h('button', { class: 'dp-btn', 'aria-label': 'Raise bid', disabled: bid >= p.tokens, onclick: () => setBid(bid + 1) }, '+')),
        h('div', { class: 'dp-row dp-center' },
          h('button', { class: 'dp-btn', onclick: () => setBid(0) }, '0'),
          h('button', { class: 'dp-btn', onclick: () => setBid(Math.ceil(p.tokens / 2)) }, 'Half'),
          h('button', { class: 'dp-btn', onclick: () => setBid(p.tokens) }, 'All in')),
        h('div', { class: 'dp-small dp-muted dp-center' }, 'Only the winner pays. Ties go to ' + (G.initiative === i ? (solo() ? 'you' : nm(i)) : nm(G.initiative)) + '.'),
        h('button', { class: 'dp-btn primary block', onclick: () => resolve(bid) }, 'Seal bid'));
      setPanel(panel, (e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === '+') { e.preventDefault(); setBid(bid + 1); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === '-') { e.preventDefault(); setBid(bid - 1); }
        else if (e.key === 'Enter') { e.preventDefault(); resolve(bid); }
      });
    });
  }

  // ---------- winner's action ----------
  function askAction(i) {
    return new Promise((resolve) => {
      const who = solo() ? 'You' : nm(i);
      const menu = () => setPanel(() => h('div', { class: 'dp-stack' },
        h('div', { class: 'qt-big' }, who + ' won the auction!'),
        h('div', { class: 'dp-row' },
          h('button', { class: 'dp-btn primary dp-grow', onclick: () => qMenu() }, '❓ Ask a question'),
          h('button', { class: 'dp-btn dp-grow', onclick: () => guessBuilder(i, 'Make the guess', true, resolve, menu) }, '🎯 Make the guess'))),
      (e) => { if (e.key === 'q' || e.key === 'Q') qMenu(); else if (e.key === 'g' || e.key === 'G') guessBuilder(i, 'Make the guess', true, resolve, menu); });

      const confirmQ = async (q) => {
        const ok = await DP.modal({ title: 'Ask this?', html: '<p><b>' + DP.esc(E.describeQ(q)) + '</b></p>',
          buttons: [{ label: 'Back', value: false }, { label: 'Ask', value: true, primary: true }] });
        if (ok) resolve({ type: 'ask', q });
      };
      const back = h.bind(null, 'button', { class: 'dp-btn ghost', onclick: () => qMenu() }, '← Back');
      const slotPick = (title, from, onPick, max = E.HAND - 1) => setPanel(() => h('div', { class: 'dp-stack' },
        h('b', null, title),
        h('div', { class: 'qt-grid' }, Array.from({ length: E.HAND }, (_, p) =>
          h('button', { class: 'dp-btn', disabled: p < from || p > max, onclick: () => onPick(p) }, 'Slot ' + (p + 1)))),
        back()), (e) => { const d = parseInt(e.key, 10); if (d >= from + 1 && d <= max + 1) onPick(d - 1); else if (e.key === 'Escape' || e.key === 'Backspace') qMenu(); });
      const numPick = (title, lo, onPick) => setPanel(() => h('div', { class: 'dp-stack' },
        h('b', null, title),
        h('div', { class: 'qt-grid n9' }, Array.from({ length: 10 - lo }, (_, k) =>
          h('button', { class: 'dp-btn', onclick: () => onPick(lo + k) }, String(lo + k)))),
        back()), (e) => { const d = parseInt(e.key, 10); if (d >= lo && d <= 9) onPick(d); else if (e.key === 'Escape' || e.key === 'Backspace') qMenu(); });

      const TYPES = [
        ['Number in slot…', () => slotPick('Which slot\'s number?', 0, (p) => confirmQ({ t: 'num', a: p }))],
        ['Colour of slot…', () => slotPick('Which slot\'s colour?', 0, (p) => confirmQ({ t: 'col', a: p }))],
        ['Sum of slots A–B…', () => slotPick('Sum from slot…', 0, (a) => {
          slotPick('…to slot (from ' + (a + 1) + ')', a + 1, (b) => confirmQ({ t: 'sum', a, b }));
        }, E.HAND - 2)],
        ['How many of number X…', () => numPick('How many copies of which number?', 1, (n) => confirmQ({ t: 'has', a: n }))],
        ['How many are X or higher…', () => numPick('Count cards at or above…', 2, (n) => confirmQ({ t: 'ge', a: n }))],
        ['How many Red cards?', () => confirmQ({ t: 'red' })],
        ['How many even numbers?', () => confirmQ({ t: 'even' })],
      ];
      function qMenu() {
        setPanel(() => h('div', { class: 'dp-stack' },
          h('b', null, 'Choose a question'),
          h('div', { class: 'qt-qlist' }, TYPES.map(([label, fn], k) => h('button', { class: 'dp-btn', onclick: fn }, (k + 1) + '. ' + label))),
          h('button', { class: 'dp-btn ghost', onclick: () => menu() }, '← Back')),
        (e) => { const d = parseInt(e.key, 10); if (d >= 1 && d <= TYPES.length) TYPES[d - 1][1](); else if (e.key === 'Escape' || e.key === 'Backspace') menu(); });
      }
      menu();
    });
  }

  // Guess builder. resolve({type:'guess', hand}); onBack may be null (final round).
  function guessBuilder(i, title, warnLoss, resolve, onBack) {
    const me = G.players[i];
    const guess = new Array(E.HAND).fill(null);
    let slot = 0;
    const poss = () => (helperOn ? E.slotPossibilities(me.know.cands) : null);
    const submit = async () => {
      if (guess.some((x) => x == null)) { DP.toast('Fill all 8 slots first.'); return; }
      const sorted = E.sortHand(guess);
      if (!E.isValidHand(sorted)) { DP.toast('Each card can appear only once.'); return; }
      const changed = !E.sameHand(sorted, guess);
      const ok = await DP.modal({ title: 'Lock in this guess?',
        html: (changed ? '<p>Your guess will be sorted into slot order.</p>' : '') +
          '<p><b>' + sorted.map((x) => DP.esc(E.cardName(x))).join(', ') + '</b></p>' +
          (warnLoss ? '<p>If any card is wrong, you lose immediately.</p>' : ''),
        buttons: [{ label: 'Back', value: false }, { label: 'Guess!', value: true, primary: true }] });
      if (ok) resolve({ type: 'guess', hand: sorted });
    };
    const place = (id) => { guess[slot] = id; slot = Math.min(E.HAND - 1, slot + 1); render(); };
    const panel = () => {
      const ps = poss();
      const single = helperOn && me.know.cands.length === 1;
      return h('div', { class: 'dp-stack' },
        h('b', null, title),
        h('div', { class: 'dp-small dp-muted' }, 'Tap a slot, then tap a card. ' + (helperOn ? 'Dimmed cards are impossible for the chosen slot.' : '')),
        h('div', { class: 'qt-hand tap' }, guess.map((id, k) => {
          const cls = 'qt-card ' + (id == null ? 'empty' : (E.col(id) ? 'blue' : 'red')) + (k === slot ? ' sel' : '');
          return h('button', { class: cls, 'aria-label': 'Slot ' + (k + 1), onclick: () => { slot = k; render(); } },
            h('span', { class: 'qt-slot' }, k + 1), id == null ? '·' : String(E.num(id)), id == null ? null : h('small', null, SUIT[E.col(id)]));
        })),
        h('div', { class: 'qt-picker' }, Array.from({ length: E.NCARDS }, (_, id) =>
          h('button', { class: 'qt-card ' + (E.col(id) ? 'blue' : 'red') + (ps && !ps[slot].has(id) ? ' dim' : '') + (guess.includes(id) ? ' on' : ''),
            'aria-label': E.cardName(id), onclick: () => place(id) }, String(E.num(id)), h('small', null, SUIT[E.col(id)])))),
        h('div', { class: 'dp-row' },
          onBack ? h('button', { class: 'dp-btn ghost', onclick: () => onBack() }, '← Back') : null,
          h('button', { class: 'dp-btn', onclick: () => { guess.fill(null); slot = 0; render(); } }, 'Clear'),
          single ? h('button', { class: 'dp-btn', onclick: () => { E.handAt(me.know.cands[0]).forEach((x, k) => { guess[k] = x; }); render(); } }, 'Fill from helper') : null,
          h('span', { class: 'dp-grow' }),
          h('button', { class: 'dp-btn primary', onclick: submit }, 'Guess')));
    };
    setPanel(panel, (e) => {
      if (e.key === 'ArrowLeft') { slot = Math.max(0, slot - 1); render(); }
      else if (e.key === 'ArrowRight') { slot = Math.min(E.HAND - 1, slot + 1); render(); }
      else if (e.key === 'Escape' && onBack) onBack();
    });
  }

  function info(text) { setPanel(() => h('div', { class: 'qt-big' }, text)); }

  // ---------- game flow ----------
  async function play(myGen) {
    const alive = () => myGen === gen;
    const isBot = (i) => G.players[i].isBot;
    const label = (i) => (mode === 'ai' && i === 0 ? 'You' : nm(i));
    const announce = (anns) => anns.forEach((a) => {
      const who = mode === 'ai' && a.player === 0 ? 'You have' : nm(a.player) + ' has';
      logger.add('📢 ' + who + (a.low ? ' 5 or fewer tokens.' : ' more than 5 tokens again.'));
      if (mode === 'pnp' || a.player === 1) DP.toast('📢 ' + who + (a.low ? ' ≤5 tokens' : ' >5 tokens'));
    });
    logger.add('🪙 Coin flip: ' + label(G.initiative) + (mode === 'ai' && G.initiative === 0 ? ' hold' : ' holds') + ' the initiative (wins ties).');

    while (!G.over) {
      const r = E.startRound(G);
      if (r.finalRound) { await finalRound(alive); return; }
      logger.add('— Round ' + r.round + (r.round > 1 ? ' (+1 token each)' : '') + ' —');
      announce(r.announcements);
      render();

      const bids = [0, 0];
      for (let i = 0; i < 2; i++) {
        if (isBot(i)) { bids[i] = E.botBid(G, i); continue; }
        if (mode === 'pnp') { await handoff(i, 'Time to bid.'); if (!alive()) return; }
        bids[i] = await askBid(i); if (!alive()) return;
      }
      info(mode === 'ai' ? G.players[1].name + ' is sealing a bid…' : 'Bids sealed…');
      await DP.sleep(mode === 'ai' ? 800 : 400); if (!alive()) return;
      const res = E.resolveBids(G, bids);
      const w = res.winner;
      logger.add('🔨 ' + label(w) + (mode === 'ai' && w === 0 ? ' win' : ' wins') + ' the auction' + (mode === 'ai' && w === 0 ? ' (you paid ' + res.paid + ').' : '.'));
      announce(res.announcements);
      render();

      let action;
      if (isBot(w)) {
        info(nm(w) + ' won the auction and is thinking…');
        await DP.sleep(900); if (!alive()) return;
        action = E.botAction(G, w);
      } else {
        if (mode === 'pnp') DP.toast(nm(w) + ' won the auction');
        action = await askAction(w); if (!alive()) return;
      }
      const out = E.act(G, w, action);
      if (out.type === 'ask') {
        logger.add('❓ ' + label(w) + ': "' + E.describeQ(out.q) + '" → ' + E.describeA(out.q, out.a));
        if (isBot(w)) DP.toast(nm(w) + ' asks: ' + E.describeQ(out.q) + ' → ' + E.describeA(out.q, out.a), 3200);
        render();
        await DP.sleep(isBot(w) ? 1200 : 500); if (!alive()) return;
      } else {
        logger.add('🎯 ' + label(w) + ' guess' + (mode === 'ai' && w === 0 ? '' : 'es') + ': ' + out.hand.map(E.cardName).join(', ') + ' — ' + (out.correct ? 'CORRECT!' : 'wrong.'));
        if (isBot(w)) { info(nm(w) + ' makes the guess…'); await DP.sleep(1200); if (!alive()) return; }
      }
    }
    finish();
  }

  async function finalRound(alive) {
    logger.add('⏰ ' + G.maxRounds + ' rounds are over: final simultaneous guess!');
    render();
    const guesses = [null, null];
    for (let i = 0; i < 2; i++) {
      if (G.players[i].isBot) { guesses[i] = E.botFinalGuess(G, i); continue; }
      if (mode === 'pnp') { await handoff(i, 'Make your final guess.'); if (!alive()) return; }
      const a = await new Promise((res) => guessBuilder(i, (mode === 'ai' ? 'Your' : nm(i) + "'s") + ' final guess', false, res, null));
      if (!alive()) return;
      guesses[i] = a.hand;
    }
    const out = E.finalShowdown(G, guesses);
    [0, 1].forEach((i) => logger.add('🎯 ' + (mode === 'ai' && i === 0 ? 'You' : nm(i)) + ': ' + (out.correct[i] ? 'correct' : 'wrong')));
    finish();
  }

  function finish() {
    keyHandler = null;
    ui.reveal = true;
    ui.panel = () => h('div', { class: 'dp-stack' }, h('div', { class: 'qt-big' }, 'Game over'),
      h('button', { class: 'dp-btn primary block', onclick: restart }, 'Play again'));
    render();
    const w = G.winner;
    const why = {
      guess: 'named the whole hand correctly',
      'wrong-guess': 'won because the other guess was wrong',
      final: 'was the only correct final guess',
      'final-tokens': 'had more tokens left after the final guesses',
      draw: '',
    }[G.reason];
    if (mode === 'ai') {
      const opp = G.players[1].name;
      let text;
      if (w === null) text = 'Draw: neither side could be separated.';
      else if (G.reason === 'guess') text = w === 0 ? 'You named ' + opp + "'s whole hand!" : opp + ' named your whole hand.';
      else if (G.reason === 'wrong-guess') text = w === 0 ? opp + ' guessed wrong, so you win!' : 'Your guess was wrong.';
      else if (G.reason === 'final') text = w === 0 ? 'Only your final guess was correct.' : 'Only ' + opp + "'s final guess was correct.";
      else text = (w === 0 ? 'You' : opp) + ' had more tokens left after the final guesses.';
      text += ' ' + opp + "'s hand: " + G.players[1].hand.map(E.cardName).join(', ') + '.';
      setTimeout(() => DP.showResult({ win: w === 0, title: w === null ? 'Draw' : (w === 0 ? 'Victory' : 'Defeat'), text, onAgain: start }), 600);
    } else {
      const text = w === null ? 'Draw.' : nm(w) + ' ' + why + '.';
      setTimeout(() => DP.showResult({ title: w === null ? 'Draw' : nm(w) + ' wins', text, onAgain: start }), 600);
    }
  }

  // ---------- network play (host-authoritative; seat 0 = host, seat 1 = client) ----------
  let lastPushed = ['', ''];

  /** Everything seat i may see: own hand and exact tokens, the rival's low/high flag, public clues. No bids, RNG or bot state. */
  function viewFor(i) {
    return {
      gameNo, me: i, setup: !!(ui && ui.setup),
      round: G.round, maxRounds: G.maxRounds, over: G.over, winner: G.winner, reason: G.reason, initiative: G.initiative,
      players: G.players.map((p, k) => ({
        name: p.name, low: p.low,
        tokens: k === i ? p.tokens : null,
        hand: (k === i && !(ui && ui.setup)) || G.over ? p.hand.slice() : null,
        clues: p.clues.map((c) => ({ q: Object.assign({}, c.q), a: c.a })),
      })),
    };
  }
  function pushViews() {
    seatIds.forEach((id, i) => {
      if (!remote(i)) return;
      const v = viewFor(i), j = JSON.stringify(v);
      if (j === lastPushed[i]) return;
      lastPushed[i] = j;
      room.push(id, 'view', v);
    });
  }
  function logAll(m) { logger.add(m); room.push('*', 'log', m); }
  function logSeat(i, m) { if (remote(i)) room.push(seatIds[i], 'log', m); else logger.add(m); }
  function toastSeat(i, m) { if (remote(i)) room.push(seatIds[i], 'toast', m); else DP.toast(m, 3200); }

  // Validate what a remote device sent; null means "use the bot move instead".
  const cleanHand = (x) => (Array.isArray(x) && x.length === E.HAND && x.every(Number.isInteger) && E.isValidHand(E.sortHand(x)) ? E.sortHand(x) : null);
  const cleanBid = (x, i) => (Number.isInteger(x) && x >= 0 && x <= G.players[i].tokens ? x : null);
  function cleanAction(x) {
    if (!x || typeof x !== 'object') return null;
    if (x.type === 'ask' && x.q && typeof x.q === 'object') {
      const q = { t: x.q.t };
      if ('a' in x.q) q.a = x.q.a;
      if ('b' in x.q) q.b = x.q.b;
      return E.validQuestion(q) ? { type: 'ask', q } : null;
    }
    if (x.type === 'guess') { const hd = cleanHand(x.hand); return hd ? { type: 'guess', hand: hd } : null; }
    return null;
  }

  /** One decision for seat i: the host's own screen, or the remote device (bot move if they drop). */
  async function decideNet(i, kind, local, bot, check) {
    if (remote(i)) {
      const a = await room.ask(seatIds[i], kind, viewFor(i), { fallback: bot });
      const c = check(a, i);
      return c != null ? c : bot();
    }
    return local();
  }
  /** Simultaneous secret choice: ask both seats at once; nothing is revealed until both answered. */
  function parallel(kind, local, bot, check, waitText) {
    const done = [false, false];
    return Promise.all([0, 1].map((i) => decideNet(i, kind,
      async () => { const v = await local(i); if (!done[1 - i]) info(waitText(1 - i)); return v; },
      () => bot(i), check).then((v) => { done[i] = true; return v; })));
  }

  async function netGame() {
    const myGen = ++gen;
    gameNo++;
    room.cancelAsks();
    mode = 'net'; me = 0; keyHandler = null; lastPushed = ['', ''];
    seatIds = room.players.map((p) => p.id);
    const names = room.players.map((p) => p.name);
    logger = DP.log();
    ui = { panel: null, reveal: false, setup: true };
    G = E.newGame({ names, bots: [false, false] }); // temporary: hands are replaced below and never sent
    room.push('*', 'newgame', gameNo);
    logAll('New game: ' + names[0] + ' vs ' + names[1] + '. Each player picks a secret hand.');
    const hands = await parallel('hand', (i) => chooseHand(i), () => E.randomHand(), cleanHand,
      (j) => 'Waiting for ' + names[j] + ' to choose a hand…');
    if (myGen !== gen) return;
    G = E.newGame({ names, hands, bots: [false, false] });
    ui.setup = false;
    logAll('Both hands are locked in.');
    render();
    playNet(myGen);
  }

  async function playNet(myGen) {
    const alive = () => myGen === gen;
    const announce = (anns) => anns.forEach((a) => {
      logAll('📢 ' + nm(a.player) + ' has ' + (a.low ? '5 or fewer tokens.' : 'more than 5 tokens again.'));
      toastSeat(1 - a.player, '📢 ' + nm(a.player) + ' has ' + (a.low ? '≤5 tokens' : '>5 tokens'));
    });
    logAll('🪙 Coin flip: ' + nm(G.initiative) + ' holds the initiative (wins ties).');
    while (!G.over) {
      const r = E.startRound(G);
      if (r.finalRound) { await finalNet(alive); return; }
      logAll('— Round ' + r.round + (r.round > 1 ? ' (+1 token each)' : '') + ' —');
      announce(r.announcements);
      render();
      const bids = await parallel('bid', (i) => askBid(i), (i) => E.botBid(G, i), cleanBid,
        (j) => 'Bid sealed. Waiting for ' + nm(j) + '…');
      if (!alive()) return;
      info('Bids sealed…');
      await DP.sleep(500); if (!alive()) return;
      const res = E.resolveBids(G, bids);
      const w = res.winner;
      logAll('🔨 ' + nm(w) + ' wins the auction.');
      logSeat(w, '🪙 You paid ' + res.paid + '.');
      announce(res.announcements);
      if (remote(w)) info(nm(w) + ' won the auction and is choosing…'); else render();
      const action = await decideNet(w, 'action', () => askAction(w), () => E.botAction(G, w), cleanAction);
      if (!alive()) return;
      const out = E.act(G, w, action);
      if (out.type === 'ask') {
        logAll('❓ ' + nm(w) + ': "' + E.describeQ(out.q) + '" → ' + E.describeA(out.q, out.a));
        toastSeat(1 - w, nm(w) + ' asks: ' + E.describeQ(out.q) + ' → ' + E.describeA(out.q, out.a));
        info(nm(w) + ' asked a question.');
        await DP.sleep(700); if (!alive()) return;
      } else {
        logAll('🎯 ' + nm(w) + ' guesses: ' + out.hand.map(E.cardName).join(', ') + ' — ' + (out.correct ? 'CORRECT!' : 'wrong.'));
      }
    }
    finishNet();
  }

  async function finalNet(alive) {
    logAll('⏰ ' + G.maxRounds + ' rounds are over: final simultaneous guess!');
    render();
    const guesses = await parallel('final',
      (i) => new Promise((res) => guessBuilder(i, 'Your final guess', false, res, null)).then((a) => a.hand),
      (i) => E.botFinalGuess(G, i), (x) => cleanHand(x),
      (j) => 'Guess locked. Waiting for ' + nm(j) + '…');
    if (!alive()) return;
    const out = E.finalShowdown(G, guesses);
    [0, 1].forEach((i) => logAll('🎯 ' + nm(i) + ': ' + (out.correct[i] ? 'correct' : 'wrong')));
    finishNet();
  }

  function resultFor(i) {
    const w = G.winner, o = nm(1 - i);
    let text;
    if (w === null) text = 'Draw: neither side could be separated.';
    else if (G.reason === 'guess') text = w === i ? 'You named ' + o + "'s whole hand!" : o + ' named your whole hand.';
    else if (G.reason === 'wrong-guess') text = w === i ? o + ' guessed wrong, so you win!' : 'Your guess was wrong.';
    else if (G.reason === 'final') text = w === i ? 'Only your final guess was correct.' : 'Only ' + o + "'s final guess was correct.";
    else text = (w === i ? 'You' : o) + ' had more tokens left after the final guesses.';
    text += ' ' + o + "'s hand: " + G.players[1 - i].hand.map(E.cardName).join(', ') + '.';
    return { win: w === null ? undefined : w === i, title: w === null ? 'Draw' : (w === i ? 'Victory' : 'Defeat'), text };
  }
  function finishNet() {
    keyHandler = null;
    ui.reveal = true;
    ui.panel = gameOverPanel;
    render();
    [0, 1].forEach((i) => {
      const r = resultFor(i);
      if (remote(i)) room.push(seatIds[i], 'result', r);
      else setTimeout(() => DP.showResult(Object.assign({}, r, { onAgain: netAgain })), 600);
    });
  }
  function gameOverPanel() {
    return h('div', { class: 'dp-stack' }, h('div', { class: 'qt-big' }, 'Game over'),
      h('button', { class: 'dp-btn primary block', onclick: netAgain }, isHost() ? 'Play again' : 'Waiting for the host…'));
  }
  function netAgain() {
    if (isHost()) netGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    logger = DP.log();
    ui = { panel: null, reveal: false, setup: true };
    DP.clear(app.main);
    const box = h('div', { class: 'dp-card' });
    app.main.appendChild(box);
    DPNet.waiting(box, 'Connected as ' + room.me.name + '. Waiting for ' + room.hostName + ' to start…');
    let curAsk = null, curGame = null;
    const cache = [null, null];
    // The deduction helper is rebuilt locally from the public clues (same as the host's).
    const candsFor = (k, clues, g) => {
      let c = cache[k];
      if (!c || c.g !== g || c.n > clues.length) c = cache[k] = { g, n: 0, cands: E.freshCands() };
      for (; c.n < clues.length; c.n++) c.cands = E.filterCands(c.cands, clues[c.n].q, clues[c.n].a);
      return c.cands;
    };
    const waitPanel = () => h('div', { class: 'qt-big' }, G.over ? 'Game over' :
      'Waiting for ' + nm(1 - me) + (ui.setup ? ' to choose a hand…' : '…'));
    const apply = (v) => {
      me = v.me;
      G = {
        round: v.round, maxRounds: v.maxRounds, over: v.over, winner: v.winner, reason: v.reason, initiative: v.initiative,
        players: v.players.map((p, k) => ({ name: p.name, low: p.low, tokens: p.tokens, hand: p.hand, clues: p.clues, isBot: false,
          know: { cands: candsFor(k, p.clues, v.gameNo) } })),
      };
      ui.setup = v.setup; ui.reveal = v.over;
      if (!curAsk) { ui.panel = v.over ? gameOverPanel : waitPanel; keyHandler = null; }
    };
    room.on('newgame', (g) => { if (g !== curGame) { curGame = g; logger.clear(); } });
    room.on('log', (m) => logger.add(m));
    room.on('toast', (m) => DP.toast(m, 3200));
    room.on('view', (v) => { apply(v); render(); });
    room.on('result', (r) => setTimeout(() => DP.showResult(Object.assign({}, r, { onAgain: netAgain })), 600));
    room.on('cancel', () => { curAsk = null; keyHandler = null; if (G) { ui.panel = G.over ? gameOverPanel : waitPanel; render(); } });
    const onAsk = (kind, run) => room.onAsk(kind, async (v, a) => {
      apply(v);
      curAsk = a;
      const ans = await run();
      if (curAsk === a) curAsk = null;
      if (!a.cancelled) { keyHandler = null; ui.panel = () => h('div', { class: 'qt-big' }, 'Sent. Waiting for ' + nm(1 - me) + '…'); render(); }
      return ans;
    });
    onAsk('hand', () => chooseHand(me));
    onAsk('bid', () => askBid(me));
    onAsk('action', () => askAction(me));
    onAsk('final', () => new Promise((res) => guessBuilder(me, 'Your final guess', false, res, null)).then((a) => a.hand));
  }

  // ---------- start ----------
  async function start() {
    const myGen = ++gen;
    keyHandler = null;
    G = null;
    DP.clear(app.main);
    const chosen = await new Promise((resolve) => {
      app.main.appendChild(h('div', { class: 'dp-card dp-stack' },
        h('div', { class: 'qt-big' }, 'Question and Truth'),
        h('p', { class: 'dp-muted' }, 'Bid in secret for the right to ask questions about your rival\'s 8 hidden cards, then win one more auction to name them all.'),
        h('button', { class: 'dp-btn primary block', onclick: () => resolve('ai') }, '🤖 Play vs AI'),
        h('button', { class: 'dp-btn block', onclick: () => resolve('pnp') }, '👥 Pass and play (2 players)'),
        h('button', { class: 'dp-btn ghost block', onclick: () => app.showRules() }, '📖 Rules')));
    });
    if (myGen !== gen) return;
    mode = chosen;
    logger = DP.log();
    ui = { panel: null, reveal: false, setup: true };
    const names = mode === 'ai' ? ['You', DP.botNames(1)[0]] : ['Player 1', 'Player 2'];
    // Temporary state so the selection screen can render (hands replaced below).
    G = E.newGame({ names, bots: [false, mode === 'ai'] });
    const hands = [null, null];
    for (let i = 0; i < 2; i++) {
      if (G.players[i].isBot) { hands[i] = E.randomHand(); continue; }
      if (mode === 'pnp') { await handoff(i, 'Choose your secret hand.'); if (myGen !== gen) return; }
      hands[i] = await chooseHand(i); if (myGen !== gen) return;
    }
    G = E.newGame({ names, hands, bots: [false, mode === 'ai'] });
    ui.setup = false;
    logger.add(mode === 'ai' ? 'You face ' + names[1] + '. Both hands are locked in.' : 'Both hands are locked in.');
    render();
    play(myGen);
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-question-and-truth', min: 2, max: 2 });
    if (!r) return start();               // unchanged local game (vs AI / pass and play)
    room = r;
    if (room.role === 'host') {
      room.onPeer((e) => DP.toast(e.type === 'leave' ? e.name + ' disconnected. A bot plays for them if they do not return.' : e.name + ' reconnected.', 3200));
      netGame();
    } else netClient();
  })();
})();
