(function () {
  'use strict';
  const { h } = DP;
  const E = window.PiggyBankEngine;
  const TOTAL_PASSES = 20;

  const RULES = `
<p><strong>Goal:</strong> don't finish last. Sealed piggy banks full of black and white coins go around the table. Whoever receives a bank must say exactly how many <strong>black</strong> coins are inside. Everyone else can call <em>suspicion</em>. Catch a wrong number and you gain a point. Call suspicion on a right number and you lose one.</p>
<h3>Setup</h3>
<ul>
<li>4 players: you and 3 bots. In a network game (2–4 people), people take bot seats and bots fill the rest.</li>
<li>5 sealed piggy banks, <strong>A</strong> to <strong>E</strong>. Each starts with <strong>1 black and 1 white</strong> coin. Everyone holds one bank. The starting player also holds the fifth bank.</li>
<li>Everyone starts on 0 points.</li>
</ul>
<h3>A turn</h3>
<ol>
<li><strong>Drop and pass.</strong> The passer secretly drops <strong>1 to 3 coins</strong> into their bank, in any mix of black and white, and hands it to another player. Everyone hears <em>how many</em> coins went in, but only the passer knows their colours.</li>
<li><strong>Declare.</strong> The receiver says how many black coins are in the bank now (white = total minus black).</li>
<li><strong>Suspicion.</strong> Every other player, the passer included, secretly decides whether to call suspicion. All calls are revealed together.
  <ul>
  <li>If nobody calls, the bank stays sealed and nobody scores.</li>
  <li>If anyone calls, the bank is opened and its contents are shown to everyone.</li>
  <li><strong>Number wrong:</strong> each suspecter gets <strong>+1</strong>, and the declarer gets <strong>−1</strong>.</li>
  <li><strong>Number right:</strong> each suspecter gets <strong>−1</strong>. The declarer doesn't score.</li>
  </ul></li>
<li><strong>Next passer.</strong> The receiver keeps the bank they were given. They then become the passer with the bank they were holding <em>before</em>, and it all repeats.</li>
</ol>
<h3>End</h3>
<ul>
<li>The game ends after <strong>${TOTAL_PASSES} passes</strong>. All banks are then opened, just for show.</li>
<li>The player with the <strong>lowest score is eliminated</strong>. <strong>You win if you aren't eliminated.</strong></li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>Banks are sealed. Nobody can look inside, not even the holder. Your only clues are what <em>you</em> dropped in, how many coins others dropped, and what was shown whenever a bank was opened.</li>
<li>Every drop must be 1–3 coins, and the number of coins is public.</li>
<li>You can't pass a bank straight back to the player who just passed to you.</li>
<li>Suspicion calls are made at the same time, and several players may call. The declarer loses only 1 point however many people caught them.</li>
<li>An opened bank is sealed again, and its contents are now public knowledge.</li>
<li>The game lasts ${TOTAL_PASSES} passes. Score ties for last place are broken by fewer times caught, then by more correct suspicions. Anyone still fully tied for last is eliminated too.</li>
<li>The optional <em>Odds</em> helper shows a probability estimate built only from what you know. It assumes other players mix their colours the way the bots do.</li>
</ul>
<h3>Controls</h3>
<p>Tap the buttons. Keyboard: when passing, <kbd>1</kbd>–<kbd>9</kbd> pick a coin mix and <kbd>Enter</kbd> passes. When declaring, <kbd>←</kbd>/<kbd>→</kbd> change the number and <kbd>Enter</kbd> confirms. When judging, <kbd>S</kbd> suspects and <kbd>T</kbd> trusts.</p>`;

  const app = DP.mount({ id: 's3-piggy-bank', rules: RULES });

  const COMBOS = [[1, 0], [0, 1], [2, 0], [1, 1], [0, 2], [3, 0], [2, 1], [1, 2], [0, 3]]; // [black, white]
  let st = null, gen = 0, log = null, ui = {};
  let pending = null;      // { kind, resolve }
  let sel = {};            // human selections for the current prompt
  let showOdds = false;
  let shakeBank = null;
  let keyHandler = null;

  // ---------- Network play (host-authoritative, see docs/ARCHITECTURE.md) ----------
  let mode = 'local';      // 'local' | 'net'
  let room = null;         // DPNet room in net mode
  let seatIds = [];        // net: DPNet player id per seat ('host' = this device on the host), null = bot
  let me = 0;              // seat shown on this screen
  let viewGame = null;     // client: game number of the last view, to rebuild on "Play again"
  const remote = (i) => mode === 'net' && room.role === 'host' && seatIds[i] != null && seatIds[i] !== 'host';
  const isHuman = (i) => (mode === 'net' ? seatIds[i] != null : i === 0);

  /** Name of seat i as seen by seat v ("You" for v's own seat). */
  const nm = (i, v) => (i === v ? 'You' : st.players[i].name);
  const pname = (i) => nm(i, me);
  const coin = (c) => h('span', { class: 'pb-coin ' + c, 'aria-hidden': 'true' });
  const coins = (b, w) => h('span', null, b, ' ', coin('b'), ' ', w, ' ', coin('w'));
  const bankName = (id) => 'Bank ' + st.banks[id].label;
  /** Coin count of a bank. Client views carry `total` because the colours are redacted. */
  const btot = (id) => { const b = st.banks[id]; return b.total != null ? b.total : E.bankTotal(st, id); };

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  /** Log a line. fn(v) builds the text as seen by seat v; remote seats get their own wording. */
  function say(fn) {
    log.add(fn(me));
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'log', fn(i)); });
  }

  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.players = h('div', { class: 'pb-players' });
    ui.banks = h('div', { class: 'pb-banks' });
    ui.panel = h('div', { class: 'dp-card pb-panel' });
    app.main.appendChild(h('div', { class: 'dp-stack' }, ui.status, ui.players, ui.banks, ui.panel));
    log = DP.log(app.main);
  }

  function start() { newGame('local'); }

  function newGame(m) {
    mode = m;
    gen++;
    pending = null; sel = {}; shakeBank = null; keyHandler = null;
    let names;
    if (mode === 'net') {
      room.cancelAsks();
      seatIds = room.players.map((p) => p.id).slice(0, 4);
      names = room.players.slice(0, 4).map((p) => p.name);
      const bots = DP.botNames(8).filter((b) => names.indexOf(b) < 0);
      while (names.length < 4) { names.push(bots.shift() || 'Bot ' + names.length); seatIds.push(null); }
      me = 0;
    } else {
      names = ['You'].concat(DP.botNames(3));
      seatIds = []; me = 0;
    }
    st = E.createGame({ names, start: DP.randInt(0, 3), totalPasses: TOTAL_PASSES });
    buildLayout();
    say((v) => 'New game. Every bank holds 1 black + 1 white coin. ' + nm(st.passer, v) + ' starts with the extra bank (' + bankName(st.bankToPass) + ').');
    render();
    loop(gen);
  }

  /**
   * Everything seat `seat` may see. Bank colours are hidden (only totals), and other players' drop colours
   * are blanked in both `adds` and `history`. Opened-bank contents and declarations are public anyway.
   * At game over every bank is revealed (as in local play).
   */
  function viewFor(seat) {
    const over = st.phase === 'over';
    const v = JSON.parse(JSON.stringify(st));
    v.banks.forEach((b) => {
      b.total = b.black + b.white;
      if (!over) { b.black = null; b.white = null; }
      b.adds.forEach((a) => { if (a.by !== seat) a.black = null; });
      b.history.forEach((e) => { if (e.type === 'add' && e.by !== seat) e.black = null; });
    });
    return { st: v, me: seat, game: gen };
  }

  // ---------- Rendering ----------
  function render() {
    if (!st) return;
    // Status
    DP.clear(ui.status);
    const mine = st.players[me];
    ui.status.append(
      h('span', { class: 'dp-pill' }, 'Pass ' + Math.min(st.passNo + (st.phase === 'over' ? 0 : 1), st.totalPasses) + '/' + st.totalPasses),
      h('span', { class: 'dp-pill ' + (mine.score > 0 ? 'good' : mine.score < 0 ? 'bad' : '') }, (mode === 'net' ? 'You (' + st.players[me].name + '): ' : 'You: ') + mine.score),
      h('span', { class: 'dp-pill accent' }, phaseLabel()));
    // Players
    DP.clear(ui.players);
    const lowest = Math.min.apply(null, st.players.map((p) => p.score));
    st.players.forEach((p, i) => {
      const turn = (st.phase === 'pass' && st.passer === i) || ((st.phase === 'declare' || st.phase === 'suspect') && st.receiver === i);
      const held = st.banks.filter((b) => E.holderOf(st, b.id) === i).map((b) => b.label).join('+');
      ui.players.appendChild(h('div', { class: 'pb-player' + (i === me ? ' me' : '') + (turn ? ' turn' : '') },
        h('div', { class: 'pb-pname' }, (p.score === lowest && st.passNo > 0 ? '⚠ ' : '') + pname(i)),
        h('div', { class: 'pb-score ' + (p.score > 0 ? 'pos' : p.score < 0 ? 'neg' : '') }, (p.score > 0 ? '+' : '') + p.score),
        h('div', { class: 'pb-hold' }, '🐷 ' + (held || '–'))));
    });
    // Banks
    DP.clear(ui.banks);
    const focus = focusBank();
    st.banks.forEach((b) => {
      const holder = E.holderOf(st, b.id);
      const el = h('div', { class: 'pb-bank' + (b.id === focus ? ' active' : '') + (holder === me ? ' mine' : '') + (b.id === shakeBank ? ' shake' : '') },
        h('span', { class: 'pb-pig', 'aria-hidden': 'true' }, '🐷'),
        h('div', { class: 'pb-blabel' }, b.label),
        h('div', { class: 'pb-bcount' }, btot(b.id) + ' ¢'),
        h('div', { class: 'pb-bholder' }, holder == null ? '' : pname(holder)));
      el.setAttribute('aria-label', bankName(b.id) + ', ' + btot(b.id) + ' coins, held by ' + (holder == null ? 'nobody' : pname(holder)));
      ui.banks.appendChild(el);
    });
    shakeBank = null;
    renderPanel();
    if (mode === 'net' && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }

  function phaseLabel() {
    if (st.phase === 'over') return 'Game over';
    if (st.phase === 'pass') return st.passer === me ? 'Your pass' : pname(st.passer) + ' passing';
    if (st.phase === 'declare') return st.receiver === me ? 'Your call' : pname(st.receiver) + ' declaring';
    return 'Suspicion?';
  }
  function focusBank() {
    if (st.phase === 'pass') return st.bankToPass;
    if (st.phase === 'declare' || st.phase === 'suspect') return st.activeBank;
    return null;
  }

  /** Everything the human legitimately knows about a bank. */
  function knowledgeNode(bankId) {
    const k = E.knownSummary(st, me, bankId);
    const b = st.banks[bankId];
    const parts = [h('div', { class: 'pb-know' },
      h('strong', null, bankName(bankId) + ': ' + k.total + ' coins. '),
      'You know of ', coins(k.knownBlack, k.knownWhite),
      k.unknown ? [' + ', k.unknown, ' ', coin('q'), ' unknown'] : ' (exact)')];
    const hist = b.history.slice(-8).map((e) => {
      if (e.type === 'add') return h('span', null, '+' + e.n + ' by ' + pname(e.by) + (e.by === me && e.black != null ? ' (' + e.black + '⚫ ' + (e.n - e.black) + '⚪)' : ''));
      if (e.type === 'declare') return h('span', null, pname(e.by) + ' said ' + e.black + '⚫');
      if (e.type === 'open') return h('span', null, 'Opened: ' + e.black + '⚫ ' + e.white + '⚪');
      return h('span', null, 'trusted');
    });
    if (hist.length) parts.push(h('div', { class: 'pb-hist' }, b.history.length > 8 ? h('span', null, '…') : null, hist));
    else parts.push(h('div', { class: 'pb-hist' }, h('span', null, 'untouched since the start')));
    return h('div', null, parts);
  }

  function oddsNode(bankId, mark) {
    if (!showOdds) return '';
    const d = E.beliefs(st, me, bankId);
    const max = Math.max.apply(null, d) || 1;
    return h('div', null,
      h('div', { class: 'pb-odds', 'aria-hidden': 'true' }, d.map((p, i) => h('div', { title: i + ' black: ' + Math.round(p * 100) + '%', style: { height: Math.max(2, Math.round(p / max * 100)) + '%', opacity: i === mark ? 1 : 0.55, outline: i === mark ? '2px solid var(--gold)' : 'none' } }))),
      h('div', { class: 'pb-odds-lbl' }, d.map((p, i) => h('span', null, String(i)))),
      h('div', { class: 'dp-small dp-muted' }, mark != null ? 'Your estimate that ' + mark + ' black is right: ' + Math.round((d[mark] || 0) * 100) + '%' : 'Your estimate of the black count (from your own knowledge only).'));
  }
  function oddsToggle() {
    return h('button', { class: 'dp-btn ghost', onclick: () => { showOdds = !showOdds; renderPanel(); } }, showOdds ? 'Hide odds' : 'Show odds');
  }

  function renderPanel() {
    const p = ui.panel;
    DP.clear(p);
    keyHandler = null;
    if (st.phase === 'over') { p.appendChild(h('h3', null, 'Game over')); return; }
    const kind = pending && pending.kind;

    if (kind === 'pass') {
      const bankId = st.bankToPass;
      const targets = E.legalTargets(st, me);
      if (sel.target == null || targets.indexOf(sel.target) < 0) sel.target = null;
      const ok = sel.combo != null && sel.target != null;
      const go = () => { if (sel.combo == null || sel.target == null) { DP.toast('Pick a coin mix and a player.'); return; } const [bl, wh] = COMBOS[sel.combo]; done({ black: bl, white: wh, target: sel.target }); };
      p.append(
        h('h3', null, 'Your pass: drop coins into ' + bankName(bankId)),
        knowledgeNode(bankId),
        h('div', { class: 'dp-small dp-muted' }, 'Choose what to drop (1–3 coins). The receiver must guess the black count.'),
        h('div', { class: 'pb-combos' }, COMBOS.map(([bl, wh], i) => h('button', {
          class: 'dp-btn' + (sel.combo === i ? ' sel' : ''), 'aria-pressed': sel.combo === i ? 'true' : 'false',
          'aria-label': bl + ' black, ' + wh + ' white',
          onclick: () => { sel.combo = i; renderPanel(); } },
          Array.from({ length: bl }, () => coin('b')), Array.from({ length: wh }, () => coin('w'))))),
        h('div', { class: 'dp-small dp-muted' }, 'Pass it to:'),
        h('div', { class: 'pb-targets' }, st.players.map((pl, i) => i === me ? null : h('button', {
          class: 'dp-btn' + (sel.target === i ? ' sel' : ''), disabled: targets.indexOf(i) < 0,
          title: targets.indexOf(i) < 0 ? 'Just passed to you' : '',
          onclick: () => { sel.target = i; renderPanel(); } }, pname(i) + (targets.indexOf(i) < 0 ? ' ⛔' : '')))),
        h('div', { class: 'pb-actions' }, h('button', { class: 'dp-btn primary', disabled: !ok, onclick: go }, 'Drop & pass')));
      keyHandler = (e) => {
        if (/^[1-9]$/.test(e.key)) { sel.combo = Number(e.key) - 1; renderPanel(); }
        else if (e.key === 'Enter') { e.preventDefault(); go(); }
      };
      return;
    }

    if (kind === 'declare') {
      const bankId = st.activeBank;
      const total = btot(bankId);
      const go = () => { if (sel.num == null) { DP.toast('Pick a number first.'); return; } done(sel.num); };
      p.append(
        h('h3', null, pname(st.from) + ' passed you ' + bankName(bankId) + '. How many black coins?'),
        knowledgeNode(bankId),
        h('div', { class: 'pb-nums' }, Array.from({ length: total + 1 }, (_, i) => h('button', {
          class: 'dp-btn' + (sel.num === i ? ' sel' : ''), 'aria-pressed': sel.num === i ? 'true' : 'false',
          'aria-label': i + ' black', onclick: () => { sel.num = i; renderPanel(); } }, String(i)))),
        sel.num != null ? h('div', { class: 'pb-say' }, 'Say: ', coins(sel.num, total - sel.num)) : '',
        oddsNode(bankId, sel.num),
        h('div', { class: 'pb-actions' }, oddsToggle(), h('button', { class: 'dp-btn primary', disabled: sel.num == null, onclick: go }, 'Declare')));
      keyHandler = (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); sel.num = sel.num == null ? 0 : Math.min(total, sel.num + 1); renderPanel(); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); sel.num = sel.num == null ? 0 : Math.max(0, sel.num - 1); renderPanel(); }
        else if (e.key === 'Enter') { e.preventDefault(); go(); }
      };
      return;
    }

    if (kind === 'suspect') {
      const d = st.declaration;
      const total = btot(d.bank);
      p.append(
        h('h3', null, pname(d.by) + ' declares ' + bankName(d.bank) + ':'),
        h('div', { class: 'pb-say' }, coins(d.black, total - d.black)),
        knowledgeNode(d.bank),
        oddsNode(d.bank, d.black),
        h('div', { class: 'dp-small dp-muted' }, 'Suspect: +1 if the number is wrong, −1 if it is right.'),
        h('div', { class: 'pb-actions' },
          oddsToggle(),
          h('button', { class: 'dp-btn', onclick: () => done(false) }, 'Trust (T)'),
          h('button', { class: 'dp-btn primary', onclick: () => done(true) }, 'Suspect! (S)')));
      keyHandler = (e) => {
        if (e.key === 's' || e.key === 'S') done(true);
        else if (e.key === 't' || e.key === 'T') done(false);
      };
      return;
    }

    // Waiting on bots: show the focus bank from your point of view.
    const f = focusBank();
    if (f != null) {
      p.append(h('h3', null, phaseLabel() + '…'), knowledgeNode(f));
      if (st.phase === 'suspect' && st.declaration) {
        const tot = btot(st.declaration.bank);
        p.append(h('div', { class: 'pb-say' }, pname(st.declaration.by) + ' said ', coins(st.declaration.black, tot - st.declaration.black)));
      }
    }
  }

  function ask(kind) {
    sel = {};
    return new Promise((resolve) => { pending = { kind, resolve }; render(); });
  }
  function done(v) {
    if (!pending) return;
    const r = pending.resolve;
    pending = null; keyHandler = null;
    r(v);
    if (mode === 'net' && st) render(); // show the waiting panel until the host's next view
  }

  /** One decision for seat i: this device's human, a remote player's device (bot if they drop), or a bot. */
  async function decide(i, kind, bot, botDelay) {
    if (remote(i)) return room.ask(seatIds[i], kind, viewFor(i), { fallback: bot });
    if (isHuman(i)) return ask(kind);
    await DP.sleep(botDelay);
    return bot();
  }

  function botPass(p) {
    const add = E.botAdd(st, p);
    return { black: add.black, white: add.white, target: E.botTarget(st, p) };
  }
  function validPass(mv, p) {
    if (!mv || typeof mv !== 'object') return false;
    const { black, white, target } = mv;
    if (!Number.isInteger(black) || !Number.isInteger(white) || black < 0 || white < 0) return false;
    const n = black + white;
    return n >= E.MIN_ADD && n <= E.MAX_ADD && E.legalTargets(st, p).indexOf(target) >= 0;
  }

  // ---------- Game loop ----------
  async function loop(myGen) {
    const alive = () => myGen === gen;
    while (alive() && st.phase !== 'over') {
      if (st.phase === 'pass') {
        const p = st.passer;
        let mv = await decide(p, 'pass', () => botPass(p), 800);
        if (!alive()) return;
        if (!validPass(mv, p)) mv = botPass(p);
        const bankId = st.bankToPass;
        E.passBank(st, p, mv.black, mv.white, mv.target);
        shakeBank = bankId;
        say((v) => (p === v ? 'You drop ' + mv.black + '⚫ ' + mv.white + '⚪' : nm(p, v) + ' drops ' + (mv.black + mv.white) + ' coin' + (mv.black + mv.white > 1 ? 's' : '')) +
          ' into ' + bankName(bankId) + ' (' + btot(bankId) + ' total) and passes it to ' + nm(mv.target, v) + '.');
        render();
      } else if (st.phase === 'declare') {
        const r = st.receiver;
        const tot = btot(st.activeBank);
        let n = await decide(r, 'declare', () => E.botDeclare(st, r), 900);
        if (!alive()) return;
        if (!Number.isInteger(n) || n < 0 || n > tot) n = E.botDeclare(st, r);
        E.declare(st, r, n);
        say((v) => nm(r, v) + (r === v ? ' declare ' : ' declares ') + bankName(st.declaration.bank) + ' has ' + n + ' black (' + (tot - n) + ' white).');
        render();
      } else if (st.phase === 'suspect') {
        const d = st.declaration;
        const sus = [];
        // Bots decide first (secretly), so they cannot react to anyone's choice.
        const botCalls = st.players.map((_, i) => (!isHuman(i) && i !== d.by) ? E.botSuspect(st, i) : false);
        // Every human judges at the same time; calls are revealed together.
        const jobs = [];
        st.players.forEach((_, i) => {
          if (i === d.by || !isHuman(i)) return;
          const j = remote(i) ? room.ask(seatIds[i], 'suspect', viewFor(i), { fallback: () => E.botSuspect(st, i) }) : ask('suspect');
          jobs.push(j.then((c) => [i, c === true]));
        });
        if (jobs.length) {
          const calls = await Promise.all(jobs);
          if (!alive()) return;
          calls.sort((a, b) => a[0] - b[0]).forEach(([i, c]) => { if (c) sus.push(i); });
        } else {
          await DP.sleep(700);
          if (!alive()) return;
        }
        botCalls.forEach((c, i) => { if (c) sus.push(i); });
        const res = E.resolve(st, sus);
        if (!sus.length) {
          say(() => 'Nobody calls suspicion. ' + bankName(res.bank) + ' stays sealed.');
        } else {
          say((v) => 'Suspicion from ' + sus.map((i) => nm(i, v)).join(', ') + '! ' + bankName(res.bank) + ' is opened: ' +
            res.truth.black + ' black, ' + res.truth.white + ' white. ' +
            (res.wrong ? nm(res.declarer, v) + ' was wrong: suspecters +1, ' + nm(res.declarer, v) + ' −1.' : nm(res.declarer, v) + ' was right: suspecters −1.'));
          if (sus.indexOf(me) >= 0) DP.toast(res.wrong ? 'Good call! +1' : 'They were right. −1');
          else if (res.declarer === me) DP.toast(res.wrong ? 'Caught! −1' : 'You were right!');
        }
        render();
        await DP.sleep(sus.length ? 1300 : 600);
        if (!alive()) return;
      }
    }
    if (alive()) finish(myGen);
  }

  async function finish(myGen) {
    render();
    st.banks.forEach((b) => say(() => 'Final reveal: ' + bankName(b.id) + ' held ' + b.black + ' black, ' + b.white + ' white.'));
    await DP.sleep(600);
    if (myGen !== gen) return;
    const result = {
      rank: E.ranking(st), out: E.eliminated(st),
      players: st.players.map((p) => ({ name: p.name, score: p.score, caught: p.caught, rightCalls: p.rightCalls, wrongCalls: p.wrongCalls })),
    };
    if (mode === 'net') room.push('*', 'result', result);
    showResult(result);
  }

  /** Result dialog for the seat shown on this screen (me). */
  function showResult(r) {
    const rank = r.rank, out = r.out, P = r.players;
    const win = out.indexOf(me) < 0;
    const who = (i) => (i === me ? 'You' : P[i].name);
    const rows = rank.map((i, k) => '<tr><td>' + (k + 1) + '.</td><td>' + DP.esc(who(i)) + (out.indexOf(i) >= 0 ? ' ❌' : '') + '</td><td>' + P[i].score +
      '</td><td>' + P[i].caught + '</td><td>' + P[i].rightCalls + '/' + (P[i].rightCalls + P[i].wrongCalls) + '</td></tr>').join('');
    const place = mode === 'net' ? ' You placed ' + (rank.indexOf(me) + 1) + ' of ' + rank.length + '.' : '';
    const html = '<p>' + (win ? 'You survive the prison match.' : 'You finished last and are eliminated.') + place + '</p>' +
      '<table class="pb-final"><tr><th></th><th>Player</th><th>Pts</th><th>Caught</th><th>Calls</th></tr>' + rows + '</table>' +
      '<p class="dp-small dp-muted">Caught = times your number was wrong and suspected. Calls = correct/total suspicions.</p>';
    DP.showResult({ win, title: win ? 'Safe!' : 'Eliminated', html, onAgain: mode === 'net' ? netAgain : start });
  }
  function netAgain() {
    if (room.role === 'host') newGame('net');
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Network client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    st = null;
    buildLayout();
    DPNet.waiting(ui.panel, 'Connected as ' + room.me.name + '. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      if (viewGame !== v.game) {
        // New game (first view, or the host pressed "Play again"): fresh board and log.
        if (viewGame != null) { buildLayout(); const m = document.querySelector('.dp-modal-backdrop'); if (m) m.remove(); }
        viewGame = v.game;
      }
      st = v.st; me = v.me;
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('result', (r) => showResult(r));
    room.on('cancel', () => { pending = null; keyHandler = null; if (st) render(); });
    ['pass', 'declare', 'suspect'].forEach((kind) => room.onAsk(kind, (v) => { apply(v); return ask(kind); }));
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-piggy-bank', min: 2, max: 4 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newGame('net'); else netClient();
  })();
})();
