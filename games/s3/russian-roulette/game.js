(function () {
  'use strict';
  const { h } = DP;
  const E = window.RouletteEngine;
  const C = E.COSTS;
  const N = 6;

  const RULES = `
<p><strong>Goal:</strong> don't be standing in front of a loaded chamber when the gun fires. Six players stand in a circle around a revolver. Each player stands at one chamber, lettered <strong>A–F</strong>. <strong>Two</strong> of the six chambers hold hidden bullets. When the gun fires, the <strong>2 players in front of the bullets are eliminated</strong>.</p>
<h3>Setup</h3>
<ul>
<li>You play against 5 bots. You stand at chamber <strong>A</strong>, at the bottom of the circle. The letters go clockwise.</li>
<li>Two bullets go into random chambers. Nobody knows where they are.</li>
<li>Everyone starts with <strong>14 credits</strong>.</li>
</ul>
<h3>Turns</h3>
<p>Players take turns clockwise, starting from a random player. On your turn you <strong>must buy exactly one action</strong>:</p>
<ul>
<li><strong>Wait</strong> (${C.wait}): do nothing.</li>
<li><strong>Public reveal</strong> (${C.reveal}): pick 2 chambers. Their contents are shown to everyone.</li>
<li><strong>Private peek</strong> (${C.peek}): pick 2 chambers. Only you see their contents. Everyone else sees which chambers you looked at.</li>
<li><strong>Rotate 1</strong> (${C.rot1}): turn the cylinder one step, clockwise or counter-clockwise. Every chamber's contents move to the next player in that direction.</li>
<li><strong>Rotate 2</strong> (${C.rot2}): turn the cylinder two steps in either direction.</li>
<li><strong>Swap</strong>: exchange the contents of any 2 chambers. A swap is too expensive to buy in one turn. First spend a turn on <strong>Load swap</strong> (${C.prime}). On a later turn, spend <strong>Swap</strong> (${C.swap}) to do it. Everyone can see that you have a swap loaded.</li>
<li><strong>Stand down</strong> (all remaining credits): spend everything you have left and do nothing.</li>
</ul>
<p>Rotations and swaps are public, so everyone knows where already-seen contents went. Players with 0 credits are skipped.</p>
<h3>End</h3>
<ul>
<li>The moment a <strong>third player runs out of credits</strong>, the gun fires.</li>
<li>The two players standing in front of the loaded chambers are eliminated.</li>
<li><strong>You win if you survive.</strong></li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>The action prices above are invented. The source gives only the 14-credit budget.</li>
<li>Every turn costs at least 1 credit (no free passing), so the game always ends.</li>
<li><em>Load swap</em> plus <em>Swap</em> is our reading of "a swap can't be bought in one turn". <em>Stand down</em> is a house addition that lets you trigger the end deliberately.</li>
<li>Six players, fixed turn order clockwise from a random starting player.</li>
<li>Each chamber shows your own knowledge: 💥 = bullet, ✓ = empty, or your odds (%) that it holds a bullet. Bots' private peeks stay secret until the gun fires.</li>
</ul>
<h3>Controls</h3>
<p>Tap an action, then tap chambers if it needs them. Keyboard: <kbd>W</kbd> wait, <kbd>R</kbd> reveal, <kbd>P</kbd> peek, <kbd>1</kbd>/<kbd>2</kbd> rotate, <kbd>L</kbd> load swap, <kbd>S</kbd> swap, <kbd>A</kbd>–<kbd>F</kbd> pick chambers, <kbd>Enter</kbd> confirm, <kbd>Esc</kbd> cancel.</p>`;

  const app = DP.mount({ id: 's3-russian-roulette', rules: RULES });

  let st = null, gen = 0, log = null, ui = {};
  let picking = null;      // { type, sel: [] } while choosing chambers
  let resolveHuman = null; // resolver for the human's action promise
  let cylAngle = 0;
  let mode = 'local';     // 'local' | 'net'
  let room = null;        // DPNet room in net mode
  let seatIds = [];       // net host: DPNet player id per seat ('host' = this device), null = bot
  let me = 0;             // seat (= chamber) shown on this screen
  const L = (s) => E.LETTERS[s];
  const pname = (i, v) => (i === (v == null ? me : v) ? 'You' : st.players[i].name);
  const isHost = () => mode === 'net' && room.role === 'host';
  const remote = (i) => isHost() && seatIds[i] != null && seatIds[i] !== 'host';
  const localHuman = (i) => (mode === 'net' ? isHost() && seatIds[i] === 'host' : i === 0);

  /** Log a line that may read differently per seat (e.g. "You" vs a name, private peeks). */
  function say(textFor) {
    log.add(textFor(me));
    if (isHost()) for (let i = 0; i < N; i++) if (remote(i)) room.push(seatIds[i], 'log', textFor(i));
  }

  document.addEventListener('keydown', onKey);

  function start() { newGame('local'); }

  function newGame(m) {
    mode = m;
    gen++;
    picking = null; resolveHuman = null; cylAngle = 0;
    let names;
    if (mode === 'net') {
      me = 0;
      seatIds = room.players.map((p) => p.id);
      names = room.players.map((p) => p.name);
      const bots = DP.botNames(N - names.length);
      while (names.length < N) { names.push(bots[names.length - room.players.length]); seatIds.push(null); }
    } else {
      me = 0; seatIds = [];
      names = ['You'].concat(DP.botNames(N - 1));
    }
    st = E.createGame({ names });
    buildLayout();
    render(); // net: the first view builds the client layout before any log line arrives
    say((v) => 'Two bullets are loaded into the cylinder. ' + pname(st.current, v) + ' goes first.');
    loop(gen);
  }

  function buildLayout() {
    DP.clear(app.main);
    ui.status = h('div', { class: 'dp-status' });
    ui.ring = h('div', { class: 'rr-ring' });
    ui.prompt = h('div', { class: 'rr-prompt dp-small' });
    ui.actions = h('div', { class: 'rr-actions' });
    const wrap = h('div', { class: 'dp-stack' }, ui.status, ui.ring, ui.prompt, ui.actions);
    app.main.appendChild(wrap);
    log = DP.log(wrap);
    buildRing();
  }

  // ---------- Ring ----------
  function buildRing() {
    DP.clear(ui.ring);
    const holes = [];
    for (let i = 0; i < N; i++) {
      const a = (Math.PI / 2) + i * 2 * Math.PI / N;
      holes.push(`<circle cx="${50 + 26 * Math.cos(a)}" cy="${50 + 26 * Math.sin(a)}" r="9" class="rr-hole"/>`);
    }
    ui.cyl = h('div', { class: 'rr-cyl', html: `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" class="rr-cyl-body"/>${holes.join('')}<circle cx="50" cy="50" r="7" class="rr-pin"/></svg>` });
    ui.center = h('div', { class: 'rr-center' }, ui.cyl, h('div', { class: 'rr-center-label dp-small dp-muted' }, '↻ clockwise'));
    ui.ring.appendChild(ui.center);
    ui.st = [];
    for (let i = 0; i < N; i++) {
      // Rotate the picture so this screen's seat sits at the bottom (direction is unchanged).
      const a = (Math.PI / 2) + ((i - me + N) % N) * 2 * Math.PI / N;
      const x = 50 + 36 * Math.cos(a), y = 50 + 36 * Math.sin(a);
      const b = h('button', { class: 'rr-st', style: { left: x + '%', top: y + '%' }, onclick: () => tapStation(i) });
      ui.st.push(b);
      ui.ring.appendChild(b);
    }
  }

  function chamberView(s, final) {
    if (final) return st.chambers[s] ? { icon: '💥', cls: 'bullet' } : { icon: '✓', cls: 'empty' };
    const k = st.know[me][s];
    if (k === true) return { icon: '💥', cls: 'bullet' };
    if (k === false) return { icon: '✓', cls: 'empty' };
    const p = E.probs(st, me)[s];
    if (p === 0) return { icon: '✓', cls: 'empty' };
    if (p >= 1) return { icon: '💥', cls: 'bullet' };
    return { icon: Math.round(p * 100) + '%', cls: 'unk' };
  }

  function render() {
    if (!st) return;
    const final = st.over;
    const zc = E.zeroCount(st);
    const mine = st.players[me];
    DP.clear(ui.status);
    ui.status.appendChild(h('span', { class: 'dp-pill accent' }, final ? 'Fired!' : (st.current === me ? 'Your turn' : pname(st.current) + "'s turn")));
    if (mode === 'net') ui.status.appendChild(h('span', { class: 'dp-pill' }, 'You: chamber ' + L(me)));
    ui.status.appendChild(h('span', { class: 'dp-pill' }, '💳 ' + mine.credits));
    ui.status.appendChild(h('span', { class: 'dp-pill' + (zc >= 2 ? ' bad' : '') }, 'Broke ' + zc + '/' + E.ZERO_TO_FIRE));
    if (mine.primed) ui.status.appendChild(h('span', { class: 'dp-pill good' }, 'Swap loaded'));

    for (let i = 0; i < N; i++) {
      const pl = st.players[i];
      const v = chamberView(i, final);
      const dead = final && st.dead.indexOf(i) >= 0;
      const b = ui.st[i];
      b.className = 'rr-st' + (i === me ? ' me' : '') + (!final && st.current === i ? ' cur' : '') +
        (pl.credits <= 0 ? ' broke' : '') + (dead ? ' dead' : '') +
        (picking ? ' pickable' : '') + (picking && picking.sel.indexOf(i) >= 0 ? ' sel' : '');
      b.setAttribute('aria-label', 'Chamber ' + L(i) + ', ' + pname(i) + ', ' + pl.credits + ' credits, ' + v.icon);
      DP.clear(b);
      b.appendChild(h('span', { class: 'rr-ch ' + v.cls }, h('b', null, L(i)), h('span', null, v.icon)));
      b.appendChild(h('span', { class: 'rr-name' }, (dead ? '💀 ' : '') + pname(i)));
      b.appendChild(h('span', { class: 'rr-cred dp-muted' }, pl.credits + 'c' + (pl.primed ? ' ⇄' : '')));
    }
    ui.cyl.style.transform = 'rotate(' + cylAngle + 'deg)';
    renderActions();
    if (isHost()) for (let i = 0; i < N; i++) if (remote(i)) room.push(seatIds[i], 'view', viewFor(i));
  }

  /** Everything seat i may see: public credits/swaps/turn, its OWN knowledge only, and the chambers only once the gun has fired. */
  function viewFor(i) {
    return {
      me: i, cylAngle, current: st.current, turn: st.turn, over: st.over,
      players: st.players.map((p) => ({ name: p.name, credits: p.credits, primed: p.primed })),
      know: st.know[i].slice(),
      chambers: st.over ? st.chambers.slice() : null,
      dead: st.over ? st.dead.slice() : null,
    };
  }

  function renderActions() {
    DP.clear(ui.actions);
    DP.clear(ui.prompt);
    if (st.over) return;
    const myTurn = st.current === me && resolveHuman;
    if (picking) {
      const need = 2 - picking.sel.length;
      ui.prompt.textContent = E.LABELS[picking.type] + ': ' + (need > 0 ? 'tap ' + need + ' more chamber' + (need > 1 ? 's' : '') + '.' : 'confirm?');
      ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: cancelPick }, 'Cancel'));
      ui.actions.appendChild(h('button', { class: 'dp-btn primary', disabled: need > 0, onclick: confirmPick }, 'Confirm (' + C[picking.type] + ')'));
      return;
    }
    if (!myTurn) { ui.prompt.textContent = st.players[me].credits <= 0 ? 'You are out of credits. Watch and pray.' : 'Waiting for ' + pname(st.current) + '…'; }
    else ui.prompt.textContent = 'Choose one action.';
    const types = myTurn ? E.legalTypes(st, me) : [];
    const mine = st.players[me];
    const defs = [
      ['wait', 'Wait', C.wait], ['reveal', 'Public reveal', C.reveal], ['peek', 'Private peek', C.peek],
      ['rot1', 'Rotate 1', C.rot1], ['rot2', 'Rotate 2', C.rot2],
      mine.primed ? ['swap', 'Swap', C.swap] : ['prime', 'Load swap', C.prime],
      ['fold', 'Stand down', mine.credits],
    ];
    for (const [t, label, cost] of defs) {
      ui.actions.appendChild(h('button', { class: 'dp-btn rr-act', disabled: types.indexOf(t) < 0, onclick: () => chooseAction(t) },
        label, h('span', { class: 'rr-cost' }, String(cost))));
    }
  }

  // ---------- Human input ----------
  async function chooseAction(t) {
    if (!resolveHuman || st.current !== me || picking) return;
    if (E.legalTypes(st, me).indexOf(t) < 0) return;
    if (t === 'reveal' || t === 'peek' || t === 'swap') { picking = { type: t, sel: [] }; render(); return; }
    if (t === 'rot1' || t === 'rot2') {
      const cw = '↻ Clockwise', ccw = '↺ Counter-clockwise';
      const c = await DP.choose(E.LABELS[t] + ' (' + C[t] + ' credits)', [cw, ccw, 'Cancel'], '<p>Which way should the cylinder turn? Every chamber moves ' + (t === 'rot1' ? 'one step' : 'two steps') + ' in that direction.</p>');
      if (c === 'Cancel' || !resolveHuman) return;
      return submit({ type: t, dir: c === cw ? 1 : -1 });
    }
    if (t === 'fold') {
      const ok = await DP.confirm('Stand down?', '<p>Spend all ' + st.players[me].credits + ' remaining credits and do nothing for the rest of the game.' + (E.zeroCount(st) === 2 ? ' <strong>This fires the gun immediately.</strong>' : '') + '</p>');
      if (!ok || !resolveHuman) return;
      return submit({ type: 'fold' });
    }
    submit({ type: t });
  }
  function tapStation(i) {
    if (!picking) return;
    const k = picking.sel.indexOf(i);
    if (k >= 0) picking.sel.splice(k, 1);
    else if (picking.sel.length < 2) picking.sel.push(i);
    render();
  }
  function cancelPick() { picking = null; render(); }
  function confirmPick() {
    if (!picking || picking.sel.length !== 2) return;
    const a = { type: picking.type, targets: picking.sel.slice() };
    picking = null;
    submit(a);
  }
  function submit(a) {
    if (!resolveHuman) return;
    if (E.validate(st, me, a)) { DP.toast(E.validate(st, me, a)); return; }
    const r = resolveHuman; resolveHuman = null;
    r(a);
  }
  function onKey(e) {
    if (document.querySelector('.dp-modal-backdrop') || !st || st.over) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (picking) {
      const idx = E.LETTERS.toLowerCase().indexOf(key);
      if (idx >= 0 && idx < N) { tapStation(idx); e.preventDefault(); }
      else if (key === 'enter') { confirmPick(); e.preventDefault(); }
      else if (key === 'escape') cancelPick();
      return;
    }
    if (!resolveHuman) return;
    const map = { w: 'wait', r: 'reveal', p: 'peek', 1: 'rot1', 2: 'rot2', l: 'prime', s: 'swap' };
    if (map[key]) { e.preventDefault(); chooseAction(map[key]); }
  }

  // ---------- Narration ----------
  /** Describe an event as seat v sees it. Private peek results are shown only to the peeker. */
  function describe(ev, v) {
    const who = pname(ev.player, v);
    const tg = ev.targets ? ev.targets.map(L).join(' & ') : '';
    switch (ev.type) {
      case 'wait': return who + ' waited (−1).';
      case 'reveal': return who + ' publicly revealed ' + ev.seen.map((x) => L(x.station) + (x.bullet ? ' 💥 BULLET' : ' ✓ empty')).join(', ') + ' (−' + ev.cost + ').';
      case 'peek':
        if (ev.player === v) return 'You privately peeked: ' + ev.seen.map((x) => L(x.station) + (x.bullet ? ' 💥 BULLET' : ' ✓ empty')).join(', ') + ' (−' + ev.cost + ').';
        return who + ' privately peeked at ' + tg + ' (−' + ev.cost + ').';
      case 'rot1': case 'rot2':
        return who + ' rotated the cylinder ' + (ev.type === 'rot1' ? '1 step ' : '2 steps ') + (ev.dir === 1 ? 'clockwise ↻' : 'counter-clockwise ↺') + ' (−' + ev.cost + ').';
      case 'prime': return who + ' loaded a swap (−' + ev.cost + ').';
      case 'swap': return who + ' swapped the contents of ' + tg + ' (−' + ev.cost + ').';
      case 'fold': return who + ' stood down, spending all ' + ev.cost + ' credits.';
    }
    return who + ' acted.';
  }

  /** One decision for seat p: this device's human, a remote player's device (bot takes over if they drop), or a bot. */
  async function decide(p, g) {
    const bot = () => E.botChoose(st, p);
    if (remote(p)) {
      const a = await room.ask(seatIds[p], 'act', viewFor(p), { fallback: bot });
      if (g !== gen) return null;
      // Never trust a client's answer blindly.
      return a && typeof a === 'object' && !E.validate(st, p, a) ? a : bot();
    }
    if (localHuman(p)) return new Promise((res) => { resolveHuman = res; renderActions(); });
    await DP.sleep(800);
    return bot();
  }

  // ---------- Main loop ----------
  async function loop(g) {
    while (!st.over) {
      const p = st.current;
      render();
      const a = await decide(p, g);
      if (g !== gen) return;
      const ev = E.apply(st, a);
      if (ev.type === 'rot1' || ev.type === 'rot2') cylAngle += (ev.type === 'rot1' ? 60 : 120) * ev.dir;
      say((v) => describe(ev, v));
      if (st.players[p].credits <= 0 && ev.type !== 'fold') say((v) => pname(p, v) + (p === v ? ' are' : ' is') + ' out of credits.');
      render();
      if (!localHuman(p)) { await DP.sleep(500); if (g !== gen) return; }
    }
    await finish(g);
  }

  async function finish(g) {
    say(() => '💥 A third player is out of credits. The gun fires!');
    render();
    ui.ring.classList.add('rr-fire');
    await DP.sleep(900);
    if (g !== gen) return;
    say((v) => 'Eliminated: ' + victimsText(v) + '.');
    await DP.sleep(700);
    if (g !== gen) return;
    if (isHost()) room.push('*', 'result', { turn: st.turn });
    showFinal();
  }

  function victimsText(v) { return st.dead.map((s) => pname(s, v) + ' (' + L(s) + ')').join(' and '); }

  /** Result dialog for the seat on this screen. */
  function showFinal() {
    const lost = st.dead.indexOf(me) >= 0;
    DP.showResult({
      win: !lost,
      title: lost ? 'Bang. You are eliminated' : 'You survived!',
      text: 'The bullets were in chambers ' + st.dead.map(L).join(' and ') + '. Eliminated: ' + victimsText(me) + '. You finished with ' + st.players[me].credits + ' credits.',
      onAgain: mode === 'net' ? netAgain : start,
    });
  }

  function netAgain() {
    if (room.role === 'host') { room.cancelAsks(); newGame('net'); }
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Network client: render the host's views, answer its asks ----------
  function netClient() {
    mode = 'net';
    st = null;
    DP.clear(app.main);
    const wait = h('div', { class: 'dp-stack' });
    app.main.appendChild(wait);
    DPNet.waiting(wait, 'Connected. Waiting for ' + room.hostName + ' to start…');
    let lastTurn = -1;
    const apply = (v) => {
      const fresh = !st || v.turn < lastTurn; // first view or a new game
      const seatChanged = v.me !== me;
      lastTurn = v.turn;
      me = v.me;
      cylAngle = v.cylAngle;
      const know = [];
      for (let i = 0; i < N; i++) know.push(i === me ? v.know.slice() : new Array(N).fill(null));
      st = {
        n: N, current: v.current, turn: v.turn, over: v.over,
        players: v.players.map((p) => ({ name: p.name, credits: p.credits, primed: p.primed })),
        know,
        chambers: v.chambers || new Array(N).fill(false),
        dead: v.dead,
      };
      if (fresh) { picking = null; buildLayout(); }
      else if (seatChanged) buildRing();
      if (!st.over) ui.ring.classList.remove('rr-fire');
    };
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (m) => { if (log) log.add(m); });
    room.on('result', () => { if (!st || !st.over) return; ui.ring.classList.add('rr-fire'); showFinal(); });
    room.on('cancel', () => { picking = null; resolveHuman = null; if (st) render(); });
    room.onAsk('act', (v) => {
      apply(v);
      picking = null;
      return new Promise((res) => { resolveHuman = res; render(); });
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-russian-roulette', min: 2, max: N });
    if (!r) return start();
    room = r;
    room.onPeer && room.role === 'host' && room.onPeer((e) => {
      if (!st || st.over || !log) return;
      const i = seatIds.indexOf(e.id);
      if (i < 0) return;
      say((v) => pname(i, v) + (e.type === 'leave' ? ' lost connection. A bot plays for them until they return.' : ' reconnected.'));
    });
    if (room.role === 'host') newGame('net'); else netClient();
  })();
})();
