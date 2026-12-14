(function () {
  'use strict';
  const { h } = DP;
  const E = window.MysteryStockEngine;
  const ME = 0;
  const NBOTS = 5;

  const RULES = `
<p><b>Goal:</b> finish 20 rounds of trading with the most money. Whoever ends in <b>last place is eliminated</b>. You win by avoiding last place, and finishing 1st is the real prize.</p>
<h3>Setup</h3>
<ul>
<li>You and ${NBOTS} AI traders each start with <b>${E.fmt(E.START_CASH)} won</b> in cash and <b>${E.START_PIECES} pieces</b>.</li>
<li>There are 10 fictional companies. Each one's price follows its own <b>secret rule</b>, for example "Rises 10% on odd rounds and falls 5% on even rounds."</li>
<li>Each company shows its rule as a row of blanks, and every blank tells you how many letters the hidden word has. Two opening prices (rounds 0 and 1) are already on the chart.</li>
</ul>
<h3>Each round</h3>
<ol>
<li><b>Trade:</b> buy or sell whole shares of any company at its current price, as often as you like. There are no fees and no short selling.</li>
<li>Everyone trades at the same time. Nobody sees anyone else's orders.</li>
<li>When you press <b>End round</b>, every price moves by its rule. Then the round's <b>buyers and sellers</b> are published for each company: the number of players who bought more of it than they sold, and the other way round.</li>
</ol>
<h3>How the rules get revealed</h3>
<ul>
<li>Rounds 1&ndash;5: a quarter of each rule's words are visible. Round 6: half. Round 11: three quarters. From round 16, the whole rule.</li>
<li>Rules only use what you can see: the round number, prices (this company's or another's), last round's moves, and this round's buyers and sellers.</li>
<li>Every rule moves its price by a percentage. Prices are rounded to the nearest won and never fall below ${E.MIN_PRICE}.</li>
</ul>
<h3>Pieces (2 each)</h3>
<ul>
<li><b>Cash in:</b> spend a piece for +${E.fmt(E.PIECE_CASH)} won straight away.</li>
<li><b>Peek:</b> spend a piece to see the <i>next quarter</i> of one company's rule early. Only you see it.</li>
</ul>
<h3>Secret (once per game)</h3>
<ul>
<li>Once per game you may put a <b>Secret</b> on one company. For the next 2 rounds, its price and buyer/seller numbers are hidden from everyone except you, and nobody else can trade it.</li>
<li>Everyone is told which stock went dark, but not who did it. Once the 2 rounds are over, its full history is shown again.</li>
</ul>
<h3>End of the game</h3>
<ul>
<li>After round 20, prices move one last time and become the <b>final prices</b>. Any pieces you have not used are cashed in automatically.</li>
<li>Net worth = cash + shares &times; final price. Every rule is then shown in full.</li>
<li>Standings are posted after rounds 5, 10 and 15. Stocks under a Secret are valued at their last public price.</li>
</ul>
<h3>Controls</h3>
<ul><li>Tap a company to open it. Keyboard: <b>&uarr;/&darr;</b> picks a company, <b>B</b> buys and <b>S</b> sells the chosen amount, and <b>E</b> ends the round.</li>
<li><b>Play with friends:</b> up to 6 people can play on their own devices (Host game / Join with code). Everyone trades at the same time, and a round closes once every player has pressed End round. AI traders fill the empty seats.</li></ul>
<h3>House rules</h3>
<p>The show's exact rule texts and thresholds are not public. This version adds: a 20-round game with 6 traders; rules drawn from a fixed library of 11 rule types; "more buyers than sellers" counted by players, not by shares; word reveals at rounds 1, 6, 11 and 16; blanks that show word length; trading frozen for others during a Secret; ${E.START_PIECES} starting pieces that are auto-cashed at the end; last place loses. The AI traders reason from the same public data and blanks you see. On Easy they study only a few stocks each round and misjudge more often. On Hard they study every stock.</p>`;


  const app = DP.mount({ id: 's3-mystery-stock-market', rules: RULES });
  const SEATS = 1 + NBOTS;

  let gen = 0;
  let g = null, sel = 0, qty = 10, busy = false, log = null, level = 'normal';
  let ui = {};

  // ---------- network play state ----------
  let mode = 'local';    // 'local' | 'net'
  let room = null;       // DPNet room when mode === 'net'
  let seatIds = [];      // net host: DPNet player id per seat ('host' = this device, null = bot)
  let me = 0;            // seat shown on this screen
  let nHumans = 1;       // net: seats 0..nHumans-1 are people
  let gid = 0;           // net: game number, so clients know when a new game starts
  let doneSeat = [];     // net host: seat finished trading this round
  let hostDone = null;   // net host: resolves when the host presses End round
  let masks = null;      // net client: rule masks sent by the host
  let turnOpen = false;  // net client: host is waiting for my trades
  let turnResolve = null;// net client: answers the host's 'turn' ask
  let waitingOn = [];    // net: names of people still trading
  let names = [];
  const lastView = {};   // net host: last JSON pushed per seat
  const isNet = () => mode === 'net';
  const isClient = () => mode === 'net' && room && room.role === 'client';
  const remote = (i) => mode === 'net' && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';
  const isBotSeat = (p) => (isNet() ? p >= nHumans : p !== 0);

  function start(net) {
    gen++;
    busy = false;
    DP.clear(app.main);
    const pick = (lv) => () => { level = lv; if (net) playNet(); else play(); };
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', { style: { margin: 0 } }, '📈 Mystery Stock Market'),
        h('p', { class: 'dp-muted', style: { margin: 0 } },
          'Ten companies, ten hidden rules. Work out each rule from the price history and the words revealed so far, then trade for 20 rounds. Do not finish last.'),
        net ? h('p', { class: 'dp-small', style: { margin: 0 } },
          `Traders: ${room.players.map((p) => p.name).join(', ')}` + (room.players.length < SEATS ? `, plus ${SEATS - room.players.length} AI.` : '.')) : null,
        h('strong', null, 'AI trader skill'),
        h('div', { class: 'dp-row' },
          h('button', { class: 'dp-btn dp-grow', onclick: pick('easy') }, 'Easy'),
          h('button', { class: 'dp-btn primary dp-grow', onclick: pick('normal') }, 'Normal'),
          h('button', { class: 'dp-btn dp-grow', onclick: pick('hard') }, 'Hard')),
        h('button', { class: 'dp-btn ghost', onclick: () => DP.modal({ title: 'How to play', html: RULES }) }, 'Read the rules'))));
  }

  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.list = h('div', { class: 'msm-list', role: 'listbox', 'aria-label': 'Companies' });
    ui.detail = h('div', { class: 'dp-card msm-detail' });
    ui.actions = h('div', { class: 'dp-row msm-actions' });
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, ui.status,
      h('div', { class: 'msm-grid' }, ui.list, ui.detail), ui.actions, logWrap));
    log = DP.log(logWrap);
  }

  /** Public log line: on the host it is mirrored to every client. Private lines use log.add. */
  function say(m) {
    log.add(m);
    if (isNet() && room.role === 'host') room.push('*', 'log', String(m));
  }

  function play() {
    gen++;
    mode = 'local'; me = 0;
    names = ['You'].concat(DP.botNames(NBOTS));
    g = E.newGame({ names, level });
    sel = 0; qty = 10; busy = false;
    buildLayout();
    log.add(`Round 1. ${names.slice(1).join(', ')} are trading against you. A quarter of every rule is visible.`);
    render();
  }

  // ---------- network host ----------
  function playNet() {
    gen++;
    const my = gen;
    mode = 'net'; me = 0; gid++;
    nHumans = Math.min(SEATS, room.players.length);
    seatIds = room.players.slice(0, nHumans).map((p) => p.id);
    while (seatIds.length < SEATS) seatIds.push(null);
    names = room.players.slice(0, nHumans).map((p) => p.name).concat(DP.botNames(SEATS - nHumans));
    g = E.newGame({ names, level });
    g.players.forEach((p, i) => { p.bot = i >= nHumans; });
    sel = 0; qty = 10; busy = false;
    for (const k of Object.keys(lastView)) delete lastView[k];
    buildLayout();
    netLoop(my); // renders and pushes the first views synchronously, so clients have a log before this line arrives
    const bots = names.slice(nHumans);
    say(`Round 1. Traders: ${names.slice(0, nHumans).join(', ')}` + (bots.length ? `, plus AI traders ${bots.join(', ')}.` : '.') + ' A quarter of every rule is visible.');
  }

  async function netLoop(my) {
    while (my === gen && !g.over) {
      const r0 = g.round;
      doneSeat = g.players.map((_, i) => i >= nHumans);
      busy = false;
      render();
      const waits = [];
      for (let i = 1; i < nHumans; i++) {
        if (!remote(i)) { doneSeat[i] = true; continue; }
        waits.push(room.ask(seatIds[i], 'turn', viewFor(i), {
          graceMs: room.isOnline(seatIds[i]) ? 20000 : 6000, // someone who already left does not hold up every round
          // Disconnected for too long: the AI trades this seat for the round.
          fallback: () => { if (my === gen && g.round === r0 && !doneSeat[i]) E.botAct(g, i); return 'bot'; },
        }).then(() => { if (my !== gen || g.round !== r0) return; doneSeat[i] = true; render(); }));
      }
      waits.push(new Promise((res) => { hostDone = res; }).then(() => { doneSeat[0] = true; busy = true; render(); }));
      await Promise.all(waits);
      hostDone = null;
      if (my !== gen) return;
      busy = true; render();
      await closeRound(my, r0);
    }
  }

  function pendingNames() {
    if (isClient()) return waitingOn;
    return doneSeat.map((d, i) => (d ? null : names[i])).filter((x) => x != null);
  }

  /** Everything seat i may see: own portfolio, prices/volumes visible to it, its own rule masks. No RNG, no rules, no bot styles. */
  function viewFor(i) {
    const P = g.P.map((row, c) => row.map((x, t) => (E.priceVisible(g, i, c, t) ? x : null)));
    const vol = g.vol.map((row, t) => (row ? row.map((v, c) => (E.volVisible(g, i, c, t) ? { buy: v.buy, sell: v.sell } : null)) : null));
    // Others' Secrets declared this round stay invisible until the round closes; owners are never revealed.
    const secrets = g.secrets.filter((s) => s.owner === i || s.r < g.round).map((s) => ({ c: s.c, r: s.r, owner: s.owner === i ? i : -1 }));
    const players = g.players.map((p, k) => (k === i
      ? { id: p.id, name: p.name, cash: p.cash, pieces: p.pieces, piecesToCash: p.piecesToCash, holdings: p.holdings.slice(), bonus: p.bonus.slice(), secretUsed: p.secretUsed }
      : { id: p.id, name: p.name }));
    const net = g.players.map((_, k) => (k === i ? g.net[i].slice() : null));
    const companies = g.companies.map((co) => ({ name: co.name, icon: co.icon, rule: g.over ? { tokens: co.rule.tokens.slice() } : null }));
    const mk = [];
    for (let c = 0; c < E.NC; c++) mk.push(E.maskFor(g, i, c));
    return {
      gid, me: i, names, humans: nHumans,
      g: { round: g.round, over: g.over, P, vol, secrets, players, net, companies },
      masks: mk, turnOpen: !g.over && !doneSeat[i], waitingOn: pendingNames(),
    };
  }

  function pushViews() {
    if (!isNet() || room.role !== 'host' || !g) return;
    seatIds.forEach((id, i) => {
      if (!remote(i)) return;
      const v = viewFor(i), j = JSON.stringify(v);
      if (lastView[i] === j) return;
      lastView[i] = j;
      room.push(id, 'view', v);
    });
  }

  /** Apply one trading action for a seat. Same engine calls the local game makes. */
  function applyAct(seat, a) {
    const c = a.c;
    const okC = Number.isInteger(c) && c >= 0 && c < E.NC;
    if (a.type === 'trade') {
      if (!okC || !Number.isFinite(a.q)) return { ok: false, msg: 'Enter a quantity.' };
      return E.trade(g, seat, c, a.q);
    }
    if (a.type === 'peek') return okC ? E.usePieceReveal(g, seat, c) : { ok: false, msg: 'Pick a company.' };
    if (a.type === 'secret') return okC ? E.declareSecret(g, seat, c) : { ok: false, msg: 'Pick a company.' };
    if (a.type === 'cash') return E.usePieceCash(g, seat);
    return { ok: false, msg: 'Unknown action.' };
  }

  function onRemoteAct(fromId, a) {
    if (!a || typeof a !== 'object') return;
    const seat = seatIds.indexOf(fromId);
    let r;
    if (!g || seat < 1 || seat >= nHumans || a.gid !== gid) r = { ok: false, msg: 'That game is over.' };
    else if (g.over || a.round !== g.round || doneSeat[seat]) r = { ok: false, msg: 'This round is already closed.' };
    else r = applyAct(seat, a);
    pushViews();
    room.push(fromId, 'res', { seq: a.seq, ok: !!r.ok, msg: r.msg || '' });
  }

  // ---------- network client ----------
  let actSeq = 0, curGid = null, standShown = null, resultShown = null;
  const actWait = new Map();

  /** Sends an action: on a client to the host (which validates it), otherwise straight to the engine. */
  function perform(a) {
    if (!isClient()) return applyAct(me, a);
    const seq = ++actSeq;
    room.send('act', Object.assign({}, a, { seq, round: g.round, gid: curGid }));
    return new Promise((res) => actWait.set(seq, res));
  }

  function netClient() {
    mode = 'net';
    DP.clear(app.main);
    app.main.appendChild(h('div', { class: 'dp-card' }, h('p', { class: 'dp-muted', style: { margin: 0 } },
      `Connected as ${room.me ? room.me.name : 'you'}. Waiting for ${room.hostName || 'the host'} to start the game…`)));
    room.on('view', (v) => applyView(v));
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('res', (r) => { const f = actWait.get(r.seq); if (f) { actWait.delete(r.seq); f(r); } });
    room.on('cancel', () => { turnResolve = null; });
    room.on('standings', (d) => {
      if (!g || d.gid !== curGid || d.round !== g.round || standShown === d.gid + ':' + d.round) return;
      standShown = d.gid + ':' + d.round;
      showStandings(d.title, d.rows);
    });
    room.on('result', (d) => {
      if (!g || d.gid !== curGid || resultShown === d.gid) return;
      resultShown = d.gid;
      finish(d.rows);
    });
    room.onAsk('turn', (v) => {
      applyView(v);
      return new Promise((res) => { turnResolve = res; render(); });
    });
  }

  function applyView(v) {
    if (v.gid !== curGid) {
      gen++;
      curGid = v.gid;
      sel = 0; qty = 10; turnResolve = null;
      document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); // last game's result dialog
      buildLayout();
      log.add(`You are ${v.names[v.me]}. Everyone trades at the same time; a round closes when every player has pressed End round.`);
    }
    g = v.g; masks = v.masks; me = v.me; names = v.names; nHumans = v.humans;
    turnOpen = v.turnOpen; waitingOn = v.waitingOn;
    busy = !turnOpen;
    render();
  }

  // ---------- helpers ----------
  const won = (n) => E.fmt(n);
  function pctChange(c, i, pid) {
    if (pid == null) pid = me;
    const a = E.priceVisible(g, pid, c, i) ? g.P[c][i] : null;
    const b = i > 0 && E.priceVisible(g, pid, c, i - 1) ? g.P[c][i - 1] : null;
    if (a == null || b == null) return null;
    return (a - b) / b * 100;
  }
  function chg(p) {
    if (p == null) return h('span', { class: 'dp-muted' }, '—');
    const cls = p > 0 ? 'up' : p < 0 ? 'down' : '';
    return h('span', { class: 'msm-chg ' + cls }, (p > 0 ? '▲' : p < 0 ? '▼' : '■') + Math.abs(p).toFixed(1) + '%');
  }
  function myWorth() { return E.visibleWorth(g, me, me); }
  // "Gone dark" marker. Secrets declared this round by someone else are not shown until the round closes.
  function darkNow(c) { return g.secrets.some((s) => s.c === c && g.round <= s.r + 2 && (s.r < g.round || s.owner === me)); }
  function maskOf(c) { return isClient() ? masks[c] : E.maskFor(g, me, c); }

  function sparkline(c) {
    const pts = [];
    const last = Math.min(g.round, g.P[c].length - 1);
    for (let i = 0; i <= last; i++) pts.push(E.priceVisible(g, me, c, i) ? g.P[c][i] : null);
    const vals = pts.filter((x) => x != null);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const W = 300, H = 70, n = Math.max(E.ROUNDS + 1, pts.length - 1);
    const X = (i) => 4 + i * (W - 8) / n, Y = (v) => hi === lo ? H / 2 : H - 6 - (v - lo) / (hi - lo) * (H - 12);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'msm-spark'); svg.setAttribute('aria-hidden', 'true');
    let d = '', pen = false;
    pts.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1) + ' '; pen = true; });
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2.5');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    pts.forEach((v, i) => {
      if (v == null) return;
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(v)); dot.setAttribute('r', i === pts.length - 1 ? 4 : 2);
      dot.setAttribute('fill', 'currentColor'); svg.appendChild(dot);
    });
    return svg;
  }

  function ruleView(c, full) {
    const mask = full && g.companies[c].rule ? g.companies[c].rule.tokens.map((w) => ({ w, len: w.length })) : maskOf(c);
    return h('div', { class: 'msm-rule' }, mask.map((m) => m.w !== null
      ? h('span', { class: 'msm-word' }, m.w)
      : h('span', { class: 'msm-blank', title: m.len + ' letters', 'aria-label': m.len + '-letter hidden word' }, '_'.repeat(m.len))));
  }

  // ---------- render ----------
  function render() {
    if (!g || !ui.list || !ui.list.isConnected) return;
    const mine = g.players[me];
    const stage = E.globalStage(g.round);
    DP.clear(ui.status).append(
      isNet() ? h('span', { class: 'dp-pill good' }, '👤 ' + names[me] + ' (you)') : '',
      h('span', { class: 'dp-pill accent' }, g.over ? 'Final' : `Round ${g.round}/${E.ROUNDS}`),
      h('span', { class: 'dp-pill' }, '💵 ' + won(mine.cash)),
      h('span', { class: 'dp-pill' }, '📊 ' + won(myWorth())),
      h('span', { class: 'dp-pill' }, '🧩 ' + mine.pieces),
      h('span', { class: 'dp-pill' + (mine.secretUsed ? '' : ' good') }, mine.secretUsed ? '🔒 used' : '🔒 ready'),
      h('span', { class: 'dp-pill' }, '📝 ' + (stage * 25) + '%'));

    DP.clear(ui.list);
    for (let c = 0; c < E.NC; c++) {
      const co = g.companies[c];
      const hidden = E.hiddenFor(g, me, c);
      const dark = darkNow(c);
      const own = mine.holdings[c];
      const row = h('button', {
        class: 'msm-row' + (c === sel ? ' sel' : '') + (hidden ? ' dark' : ''), role: 'option', 'aria-selected': c === sel ? 'true' : 'false',
        onclick: () => { sel = c; render(); },
      },
        h('span', { class: 'msm-name' }, co.icon + ' ' + co.name, dark ? ' 🔒' : ''),
        h('span', { class: 'msm-price dp-mono' }, hidden ? '??' : won(E.price(g, c))),
        hidden ? h('span', { class: 'dp-muted' }, '—') : chg(pctChange(c, g.round)),
        h('span', { class: 'msm-own dp-small' + (own ? '' : ' dp-muted') }, own ? own + ' sh' : '·'));
      ui.list.appendChild(row);
    }
    renderDetail();
    renderActions();
    pushViews();
  }

  function renderDetail() {
    const c = sel, co = g.companies[c], mine = g.players[me];
    const hidden = E.hiddenFor(g, me, c);
    const pr = hidden ? null : E.price(g, c);
    const myStage = E.stageFor(g, me, c);
    DP.clear(ui.detail);
    ui.detail.append(
      h('div', { class: 'msm-dhead' },
        h('strong', null, co.icon + ' ' + co.name),
        h('span', { class: 'dp-mono' }, hidden ? '?? won' : won(pr) + ' won')),
      h('div', { class: 'msm-sparkwrap' + (hidden ? ' dark' : '') }, sparkline(c)),
      h('div', { class: 'dp-small dp-muted' }, `Rule (${myStage * 25}% visible to you)`),
      ruleView(c, g.over));

    // history table (newest first)
    const rows = [];
    const last = Math.min(g.round, g.P[c].length - 1);
    for (let i = last; i >= 0; i--) {
      const vis = E.priceVisible(g, me, c, i);
      const vv = i >= 1 && E.volVisible(g, me, c, i) ? g.vol[i][c] : null;
      rows.push(h('tr', null,
        h('td', null, i === E.ROUNDS + 1 ? 'Final' : 'R' + i),
        h('td', { class: 'dp-mono' }, vis ? won(g.P[c][i]) : '??'),
        h('td', null, chg(pctChange(c, i))),
        h('td', { class: 'dp-mono' }, vv ? `${vv.buy}🟢 ${vv.sell}🔴` : i >= g.round || i === 0 ? '' : '??')));
    }
    ui.detail.appendChild(h('div', { class: 'msm-hist' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Rd'), h('th', null, 'Price'), h('th', null, 'Move'), h('th', null, 'Buy/Sell'))),
      h('tbody', null, rows))));

    if (g.over) return;
    const own = mine.holdings[c];
    const net = g.net[me][c];
    ui.detail.appendChild(h('div', { class: 'dp-small' },
      `You own ${own} share${own === 1 ? '' : 's'}` + (pr != null && own ? ` (${won(own * pr)} won)` : '') +
      (net ? ` · this round: ${net > 0 ? 'bought ' + net : 'sold ' + -net}` : '')));
    if (hidden) {
      ui.detail.appendChild(h('div', { class: 'dp-small dp-muted' }, '🔒 Someone put a Secret on this stock. Trading is frozen for you.'));
      return;
    }
    const input = h('input', { class: 'dp-input msm-qty', type: 'number', min: '1', step: '1', inputmode: 'numeric', value: String(qty), 'aria-label': 'Quantity' });
    input.addEventListener('input', () => { const v = parseInt(input.value, 10); qty = Number.isFinite(v) && v > 0 ? v : 0; });
    const setQ = (v) => () => { qty = Math.max(1, v); input.value = String(qty); };
    ui.detail.appendChild(h('div', { class: 'msm-trade' },
      h('div', { class: 'dp-row msm-qtyrow' },
        h('button', { class: 'dp-btn small msm-step', onclick: () => setQ(qty - 10)(), 'aria-label': 'minus 10', disabled: busy }, '−10'),
        h('button', { class: 'dp-btn small msm-step', onclick: () => setQ(qty - 1)(), 'aria-label': 'minus 1', disabled: busy }, '−'),
        input,
        h('button', { class: 'dp-btn small msm-step', onclick: () => setQ(qty + 1)(), 'aria-label': 'plus 1', disabled: busy }, '+'),
        h('button', { class: 'dp-btn small msm-step', onclick: () => setQ(qty + 10)(), 'aria-label': 'plus 10', disabled: busy }, '+10')),
      h('div', { class: 'dp-row' },
        h('button', { class: 'dp-btn primary dp-grow', disabled: busy, onclick: () => doTrade(qty) }, 'Buy'),
        h('button', { class: 'dp-btn dp-grow', disabled: busy || !own, onclick: () => doTrade(-qty) }, 'Sell'),
        h('button', { class: 'dp-btn dp-grow', disabled: busy || E.maxBuy(g, me, c) < 1, onclick: () => doTrade(E.maxBuy(g, me, c)) }, 'Buy max'),
        h('button', { class: 'dp-btn dp-grow', disabled: busy || !own, onclick: () => doTrade(-own) }, 'Sell all')),
      h('div', { class: 'dp-row' },
        h('button', { class: 'dp-btn ghost dp-grow', disabled: busy || mine.pieces < 1 || myStage >= 4, onclick: peek }, '🔍 Peek (1 🧩)'),
        h('button', { class: 'dp-btn ghost dp-grow', disabled: busy || mine.secretUsed || g.round >= E.ROUNDS || darkNow(c), onclick: secret }, '🔒 Secret'))));
  }

  function renderActions() {
    const mine = g.players[me];
    DP.clear(ui.actions);
    if (g.over) return;
    const iAmDone = isNet() && (isClient() ? !turnOpen : !!doneSeat[me]);
    if (iAmDone) {
      const wl = pendingNames();
      ui.actions.append(h('div', { class: 'dp-muted dp-grow msm-wait', 'aria-live': 'polite' },
        wl.length ? `Orders in. Waiting for ${wl.join(', ')}…` : 'Orders in. Closing the round…'));
      return;
    }
    ui.actions.append(
      h('button', { class: 'dp-btn dp-grow', disabled: busy || mine.pieces < 1, onclick: cashPiece }, `🧩 → +${won(E.PIECE_CASH)}`),
      h('button', { class: 'dp-btn primary dp-grow', disabled: busy, onclick: endRound, id: 'msm-end' },
        g.round === E.ROUNDS ? 'Finish game ▶' : 'End round ▶'));
  }

  // ---------- actions ----------
  async function doTrade(q) {
    if (busy || !g || g.over) return;
    const c = sel;
    if (!q) { DP.toast('Choose a quantity first.'); return; }
    const pr = E.price(g, c);
    const r = await perform({ type: 'trade', c, q });
    if (!r.ok) { DP.toast(r.msg); return; }
    DP.toast(`${q > 0 ? 'Bought' : 'Sold'} ${Math.abs(q)} ${g.companies[c].name} @ ${won(pr)}`);
    render();
  }
  async function peek() {
    if (busy) return;
    const c = sel;
    const ok = await DP.confirm('Peek at a rule?', `<p>Spend 1 piece to reveal the next quarter of <b>${g.companies[c].name}</b>'s rule, for your eyes only.</p>`);
    if (!ok) return;
    const r = await perform({ type: 'peek', c });
    if (!r.ok) { DP.toast(r.msg); return; }
    log.add(`🔍 You peeked at more of ${g.companies[c].name}'s rule.`);
    render();
  }
  async function secret() {
    if (busy) return;
    const c = sel;
    const ok = await DP.confirm('Use your Secret?', `<p>Hide <b>${g.companies[c].name}</b> from every other trader for the next 2 rounds. They will not see its price, and they cannot trade it. You only get one Secret per game.</p>`);
    if (!ok) return;
    const r = await perform({ type: 'secret', c });
    if (!r.ok) { DP.toast(r.msg); return; }
    log.add(`🔒 You put a Secret on ${g.companies[c].name} (rounds ${g.round + 1}–${Math.min(E.ROUNDS, g.round + 2)}).`);
    render();
  }
  async function cashPiece() {
    if (busy) return;
    const r = await perform({ type: 'cash' });
    if (!r.ok) { DP.toast(r.msg); return; }
    log.add(`🧩 You cashed in a piece: +${won(E.PIECE_CASH)} won.`);
    render();
  }

  async function endRound() {
    if (busy || !g || g.over) return;
    if (isClient()) {
      if (!turnResolve) { DP.toast('One moment: the host is still opening this round.'); return; }
      const f = turnResolve; turnResolve = null;
      turnOpen = false; busy = true; render();
      f('done');
      return;
    }
    if (isNet()) { if (hostDone) hostDone(); return; }
    const myGen = gen;
    busy = true; render();
    await closeRound(myGen, g.round);
  }

  /** Bots trade, prices move, and the next round opens (or the game ends). Shared by local and host play. */
  async function closeRound(myGen, r0) {
    for (let p = 0; p < g.players.length; p++) {
      if (!isBotSeat(p)) continue;
      await DP.sleep(260);
      if (myGen !== gen) return;
      const ev = E.botAct(g, p);
      const sec = ev.find((e) => e.type === 'secret');
      say(`${g.players[p].name} placed orders.`);
      if (sec && !isNet()) say(`🔒 ${g.companies[sec.c].name} has gone dark: someone used a Secret on it for 2 rounds.`);
    }
    // Net: announce every Secret of this round together, so nobody can tell a bot's from a person's.
    if (isNet()) g.secrets.filter((s) => s.r === r0).sort((a, b) => a.c - b.c)
      .forEach((s) => say(`🔒 ${g.companies[s.c].name} has gone dark: someone used a Secret on it for 2 rounds.`));
    await DP.sleep(300);
    if (myGen !== gen) return;
    const res = E.endRound(g);
    // narrate the moves each seat can see
    const myLine = closeLine(me, r0);
    if (myLine) log.add(myLine);
    if (isNet()) seatIds.forEach((id, i) => { if (remote(i)) { const l = closeLine(i, r0); if (l) room.push(id, 'log', l); } });
    busy = false;
    if (res.over) { render(); return finish(); }
    if (res.stageUp) say(`📝 Round ${g.round}: more rule words revealed (${E.globalStage(g.round) * 25}%).`);
    else say(`Round ${g.round} begins.`);
    if (!isNet()) render();
    if ([6, 11, 16].includes(g.round)) {
      const title = `Standings after round ${g.round - 1}`;
      if (!isNet()) { await showStandings(title); return; }
      seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'standings', { gid, round: g.round, title, rows: E.standings(g, i) }); });
      showStandings(title);
    }
  }

  function closeLine(pid, r0) {
    const moves = [];
    for (let c = 0; c < E.NC; c++) {
      const p = pctChange(c, r0 + 1, pid);
      if (p != null) moves.push({ c, p });
    }
    if (!moves.length) return null;
    moves.sort((a, b) => b.p - a.p);
    const fmtM = (m) => `${g.companies[m.c].name} ${m.p > 0 ? '+' : ''}${m.p.toFixed(0)}%`;
    return `📈 Round ${r0} close. Top: ${moves.slice(0, 2).map(fmtM).join(', ')}. Bottom: ${moves.slice(-2).reverse().map(fmtM).join(', ')}.`;
  }

  function standingsTable(rows) {
    return h('ol', { class: 'msm-stand' }, rows.map((s, i) =>
      h('li', { class: s.id === me ? 'me' : '' }, h('span', null, s.name + (isNet() && s.id === me ? ' (you)' : '')), h('span', { class: 'dp-mono' }, won(s.worth)),
        i === rows.length - 1 ? h('span', { class: 'msm-danger' }, ' ☠') : null)));
  }
  function showStandings(title, rows) {
    rows = rows || E.standings(g, me);
    return DP.modal({ title, body: h('div', null, standingsTable(rows),
      h('p', { class: 'dp-small dp-muted' }, 'Net worth at the latest public prices. Last place (☠) is eliminated at the end.')) });
  }

  async function finish(rows) {
    const myGen = gen;
    rows = rows || E.standings(g, me);
    if (isNet() && room.role === 'host') seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'result', { gid, rows }); });
    const rank = rows.findIndex((s) => s.id === me) + 1;
    log.add(`🏁 Final prices are in. You finished #${rank} of ${rows.length}.`);
    const reveal = h('div', { class: 'msm-reveal' }, g.companies.map((co, c) =>
      h('div', { class: 'msm-revrow' }, h('strong', null, co.icon + ' ' + co.name + ' '), h('span', { class: 'dp-mono dp-small' }, 'final ' + won(g.P[c][E.ROUNDS + 1])), ruleView(c, true))));
    await DP.modal({ title: 'All rules revealed', body: h('div', null, standingsTable(rows), reveal), buttons: [{ label: 'See result', value: true, primary: true }] });
    if (myGen !== gen) return;
    const worth = rows.find((s) => s.id === me).worth;
    const last = rank === rows.length;
    const title = rank === 1 ? '🏆 Market champion!' : last ? 'Eliminated' : `Survived in #${rank}`;
    const extra = worth >= 2 * E.START_CASH ? ' You doubled your money: that earns a bonus piece on the show.' : '';
    const winner = isNet() && rank !== 1 ? ` ${rows[0].name} topped the market.` : '';
    DP.showResult({
      win: !last, title,
      text: `You finished #${rank} of ${rows.length} with ${won(worth)} won (started with ${won(E.START_CASH)}).` + (last ? ' Last place goes home.' : '') + extra + winner,
      onAgain: !isNet() ? start : room.role === 'host' ? () => start(true) : () => DP.toast('Waiting for the host to start the next game…'),
    });
  }

  // ---------- keyboard ----------
  document.addEventListener('keydown', (e) => {
    if (!g || g.over || busy || !ui.list || !ui.list.isConnected) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' && e.key !== 'Enter') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : E.NC - 1)) % E.NC; render();
    } else if (e.key === 'b' || e.key === 'B') doTrade(qty);
    else if (e.key === 's' || e.key === 'S') doTrade(-qty);
    else if (e.key === 'e' || e.key === 'E') endRound();
  });

  (async () => {
    const r = await DPNet.setup({ id: 's3-mystery-stock-market', min: 2, max: SEATS });
    if (!r) return start();                // unchanged local game
    room = r;
    if (room.role === 'host') {
      mode = 'net';
      room.on('act', onRemoteAct);
      start(true);                         // host picks the AI skill, then the game starts
    } else netClient();
  })();
})();
