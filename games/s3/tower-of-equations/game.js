(function () {
  'use strict';
  const { h } = DP;
  const E = window.TowerEquationsEngine;
  const THINK_LIMIT = 60;   // seconds before an unclaimed puzzle is scrapped
  const WINDOW = 8;         // seconds to undercut after each call
  const PROVE_SEC = 60;     // seconds for you to build your tower

  const RULES = `
<p><strong>Goal:</strong> be one of the first two players to reach the escape score (7 points on the show). The last player still in the tower stays in prison and loses. You play against two bots.</p>
<h3>The blocks</h3>
<ul>
<li>Each round shows a <strong>target number</strong>, a <strong>base block</strong> (the ground floor, 1–9), and a pool of <strong>6 number blocks</strong> (1–9).</li>
<li>One <strong>move</strong> stacks one new floor: an operator block (+ − × ÷) together with one number block from the pool. Each number block can be used only once. Operators are unlimited.</li>
<li>The tower is worked out from the bottom up, one floor at a time: <code>5</code>, then <code>×4</code> makes 20, then <code>+3</code> makes 23. There is no order-of-operations trick: each floor applies to the running total.</li>
<li>Every running total must stay a <strong>positive whole number</strong>. ÷ is allowed only when it divides exactly.</li>
</ul>
<h3>A round</h3>
<ol>
<li><strong>Think.</strong> Everyone studies the blocks at the same time, against the clock. You may try towers on the board while you think.</li>
<li><strong>Call.</strong> The first player to call says how many floors (1–6) they need to reach the target. Press a number under <em>Call floors</em>.</li>
<li><strong>Undercut.</strong> After every call, the other players have ${WINDOW} seconds to call a <strong>smaller</strong> number and steal the claim. Each new call restarts the ${WINDOW}-second window.</li>
<li><strong>Prove.</strong> When the window closes, whoever holds the lowest call must build a tower that hits the target using <strong>at most</strong> that many floors.</li>
</ol>
<h3>Scoring</h3>
<ul>
<li>Built it: <strong>+1 point</strong>. Couldn't: <strong>−1 point</strong>. Nobody else scores that round.</li>
<li>Scores can go below zero.</li>
<li>Reaching the escape score makes you <strong>safe</strong>, and you leave the game. The rest keep playing.</li>
</ul>
<h3>End</h3>
<ul>
<li>The game ends when only one player is not safe. That player loses. If you escape first or second, you win.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap an operator, then a number block, to stack a floor. <strong>Undo</strong> removes the top floor and <strong>Clear</strong> removes all of them.</li>
<li>Keyboard: <kbd>+</kbd> <kbd>-</kbd> <kbd>*</kbd>/<kbd>x</kbd> <kbd>/</kbd> pick an operator, <kbd>1</kbd>–<kbd>9</kbd> stack the first unused block with that number, <kbd>Backspace</kbd> undoes, and <kbd>Enter</kbd> submits while you are proving.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>The source only says that players stack number and operator blocks to make a target, call a move count, can be undercut, and win or lose a point. The base block, the 6-block pool, one move = operator + number, bottom-up evaluation, positive whole numbers only, "at most N floors" and the timers are all this site's choices.</li>
<li>Calls are limited to 1–6 floors. Every puzzle can be solved in 2–4 floors, and the computer checks this for every puzzle.</li>
<li>You may try towers on the board during the think phase, and whatever you have built stays when you prove. You get ${PROVE_SEC} seconds to prove. Reaching the target within your call counts at once.</li>
<li>If nobody calls within ${THINK_LIMIT} seconds, the puzzle is scrapped and a new one is dealt.</li>
<li>You can choose a shorter game (4 or 5 points to escape) or the show's 7. There is also a safety cap of ${E.ROUND_CAP} rounds. If it is reached, the lowest score among the players still in loses (on a tie, the earliest seat).</li>
<li>The bots sometimes miss the shortest tower, sometimes make rash calls (especially early on), and sometimes gamble on an undercut to stop a player who is about to escape.</li>
</ul>`;

  const app = DP.mount({ id: 's3-tower-of-equations', rules: RULES });
  let session = 0;
  let goal = 5;
  const SEATS = 3;
  let room = null;           // DPNet room in LAN play (null = single device)
  let seatIds = [];          // host: seat -> DPNet player id ('host' = seat 0), null = bot
  const isClient = () => !!room && room.role === 'client';
  const remote = (i) => !!room && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';

  const opShow = (op) => (op === '-' ? '−' : op);
  const fmtPath = (pz, path) => {
    let v = pz.base; const parts = [String(pz.base)];
    for (const f of path) { v = E.applyOp(v, f.op, pz.pool[f.idx]); parts.push(opShow(f.op) + pz.pool[f.idx]); }
    return parts.join(' → ') + ' = ' + v;
  };
  /** Longest legal prefix of an untrusted floor list (from the network). */
  const cleanFloors = (pz, fl) => {
    const out = [];
    if (!Array.isArray(fl)) return out;
    for (const f of fl.slice(0, E.MAX_DECL)) {
      const c = { op: String(f && f.op), idx: Number(f && f.idx) };
      if (!E.evalTower(pz, out.concat([c])).ok) break;
      out.push(c);
    }
    return out;
  };
  const ordinal = (n) => (n === 1 ? 'first' : n === 2 ? 'second' : n === 3 ? 'third' : n + 'th');

  function setup() {
    session++;
    DP.clear(app.main);
    const opts = [4, 5, 7];
    app.main.appendChild(h('div', { class: 'dp-card dp-stack toe-setup' },
      h('h2', null, 'Tower of Equations'),
      h('p', { class: 'dp-muted' }, 'Stack blocks to hit the target in as few floors as you can. Call your floor count, but someone may undercut you. Then you have to prove it.'),
      h('p', null, h('strong', null, 'Points to escape:')),
      h('div', { class: 'dp-row toe-goalrow' }, opts.map((g) => h('button', {
        class: 'dp-btn' + (g === goal ? ' primary' : ''),
        onclick: () => { goal = g; setup(); },
      }, g + (g === 7 ? ' (show)' : g === 4 ? ' (quick)' : '')))),
      h('button', { class: 'dp-btn primary block', onclick: () => start() }, 'Start')));
  }

  /** LAN result for one seat (host and clients use the same text). */
  function showNetResult(res, seat) {
    const rank = res.safeOrder.indexOf(seat) + 1;
    const win = rank > 0 || res.loser !== seat;
    const scores = res.players.map((q) => `${q.name} ${q.score}`).join(', ');
    const lost = res.loser != null ? res.players[res.loser].name : null;
    DP.showResult({
      win,
      title: win ? 'You escaped!' : 'Locked in the tower',
      text: (rank ? `You reached ${res.goal} points ${ordinal(rank)}` : win ? 'You survived the round cap' : 'Everyone else escaped before you')
        + ` after ${res.round} rounds.` + (lost && res.loser !== seat ? ` ${lost} stays locked in.` : '') + ` Scores: ${scores}.`,
      onAgain: () => { if (room.role === 'host') start(); else DP.toast('Waiting for the host to start the next game…'); },
    });
  }

  function start() {
    const my = ++session;
    DP.clear(app.main);
    const client = isClient();
    const hostNet = !!room && !client;
    let me = 0;                                  // seat shown on this screen
    const second = (pid) => !room && pid === 0;  // single-device wording ("You call")
    let names;
    if (hostNet) {
      seatIds = room.players.slice(0, SEATS).map((p) => p.id);
      names = room.players.slice(0, SEATS).map((p) => p.name);
      if (names.length < SEATS) names = names.concat(DP.botNames(SEATS - names.length));
      while (seatIds.length < SEATS) seatIds.push(null);
    } else names = ['You'].concat(DP.botNames(2));
    let state = client ? { players: [], round: 0, goal, safeOrder: [], over: false } : E.newGame(names, goal);
    if (hostNet) state.players.forEach((p, i) => { p.isHuman = !!seatIds[i]; });

    // ---------- round-local UI state ----------
    let puzzle = null, floors = [], pendingOp = null;
    let phase = 'idle';          // think | challenge | prove | reveal | idle
    let bid = null, holder = null;
    let showPath = null;         // someone else's tower being demonstrated
    let proveResolve = null;
    let rid = '';                // round id (LAN views)
    let remoteFloors = null;     // host: live tower of a remote prover

    // ---------- layout ----------
    const roundPill = h('span', { class: 'dp-pill' });
    const goalPill = h('span', { class: 'dp-pill' }, '🔓 Escape at ' + goal);
    const clockPill = h('span', { class: 'dp-pill accent' }, '');
    const status = h('div', { class: 'dp-status' }, roundPill, goalPill, clockPill);
    const playersEl = h('div', { class: 'toe-players' });
    const targetEl = h('div', { class: 'toe-target' });
    const towerEl = h('div', { class: 'toe-tower', 'aria-label': 'Tower' });
    const readoutEl = h('div', { class: 'toe-readout' });
    const poolEl = h('div', { class: 'toe-pool' });
    const opsEl = h('div', { class: 'toe-ops' });
    const editEl = h('div', { class: 'toe-edit' });
    const phaseEl = h('div', { class: 'toe-phase' });
    const declEl = h('div', { class: 'toe-decl' });
    const board = h('div', { class: 'dp-card toe-board' },
      h('div', { class: 'toe-top' }, targetEl, readoutEl),
      towerEl, poolEl, opsEl, editEl);
    const actions = h('div', { class: 'dp-card toe-actions' }, phaseEl, declEl);
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack toe-wrap' }, status, playersEl, board, actions, logWrap));
    const log = DP.log(logWrap);
    if (hostNet) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }

    const opBtns = E.OPS.map((op) => h('button', {
      class: 'dp-btn toe-op', 'aria-label': 'operator ' + op, onclick: () => pickOp(op),
    }, opShow(op)));
    opBtns.forEach((b) => opsEl.appendChild(b));
    const undoBtn = h('button', { class: 'dp-btn', onclick: () => undo() }, '↶ Undo');
    const clearBtn = h('button', { class: 'dp-btn', onclick: () => { if (canBuild()) { floors = []; pendingOp = null; render(); } } }, 'Clear');
    const submitBtn = h('button', { class: 'dp-btn primary', onclick: () => finishProve('submit') }, 'Submit');
    const giveBtn = h('button', { class: 'dp-btn', onclick: () => finishProve('give') }, 'Give up');
    editEl.append(undoBtn, clearBtn, submitBtn, giveBtn);
    const declBtns = DP.range(E.MAX_DECL, 1).map((n) => h('button', {
      class: 'dp-btn toe-declbtn', 'aria-label': 'Call ' + n + ' floors', onclick: () => humanCall(n),
    }, String(n)));
    const declRow = h('div', { class: 'toe-declrow' }, declBtns);
    declEl.append(h('div', { class: 'dp-small dp-muted' }, 'Call floors:'), declRow);

    const canBuild = () => puzzle && !showPath && (phase === 'think' || phase === 'challenge' || (phase === 'prove' && holder === me));

    function pickOp(op) {
      if (!canBuild()) return;
      pendingOp = pendingOp === op ? null : op;
      render();
    }
    function pickBlock(idx) {
      if (!canBuild()) return;
      if (floors.some((f) => f.idx === idx)) return;
      if (!pendingOp) { DP.toast('Pick an operator first'); return; }
      const ev = E.evalTower(puzzle, floors);
      const r = E.applyOp(ev.value, pendingOp, puzzle.pool[idx]);
      if (r == null) { DP.toast('Not allowed: the total must stay a positive whole number'); return; }
      floors.push({ op: pendingOp, idx });
      pendingOp = null;
      render();
      if (phase === 'prove' && r === puzzle.target && floors.length <= bid) finishProve('auto');
    }
    function undo() { if (canBuild() && floors.length) { floors.pop(); render(); } }

    let lastSent = '';
    function render() {
      roundPill.textContent = client && !state.round ? 'Round —' : 'Round ' + state.round;
      if (client) goalPill.textContent = '🔓 Escape at ' + goal;
      // players
      DP.clear(playersEl);
      state.players.forEach((p, i) => {
        const tags = [];
        if (room && i === me) tags.push(h('span', { class: 'toe-tag' }, 'YOU'));
        if (p.safe) tags.push(h('span', { class: 'toe-tag good' }, 'SAFE'));
        if (holder === p.id && bid != null) tags.push(h('span', { class: 'toe-tag call' }, '🗣 ' + bid));
        playersEl.appendChild(h('div', {
          class: 'toe-player' + (holder === p.id && bid != null ? ' holder' : '') + (p.safe ? ' safe' : ''),
          style: { borderTopColor: DP.COLORS[i] },
        }, h('div', { class: 'toe-pname' }, p.name), h('div', { class: 'toe-pscore' }, p.score + ' / ' + goal), h('div', { class: 'toe-tags' }, tags)));
      });
      if (client) board.classList.toggle('dp-hidden', !puzzle);
      if (!puzzle) { if (client) declEl.classList.add('dp-hidden'); return; }
      targetEl.innerHTML = '';
      targetEl.append(h('small', null, 'Target'), h('strong', null, String(puzzle.target)));
      const path = showPath || floors;
      const ev = E.evalTower(puzzle, path);
      DP.clear(towerEl);
      towerEl.appendChild(h('div', { class: 'toe-floor base' }, h('span', { class: 'toe-fl' }, 'Base'), h('span', { class: 'toe-blk' }, String(puzzle.base)), h('span', { class: 'toe-val' }, '= ' + puzzle.base)));
      path.forEach((f, i) => {
        towerEl.appendChild(h('div', { class: 'toe-floor' + (ev.values[i] === puzzle.target ? ' hit' : '') },
          h('span', { class: 'toe-fl' }, 'F' + (i + 1)),
          h('span', { class: 'toe-blk op' }, opShow(f.op)), h('span', { class: 'toe-blk' }, String(puzzle.pool[f.idx])),
          h('span', { class: 'toe-val' }, '= ' + (ev.values[i] != null ? ev.values[i] : '?'))));
      });
      const who = showPath && holder != null && holder !== me ? state.players[holder].name + "'s tower" : 'Your tower';
      readoutEl.innerHTML = '';
      readoutEl.append(h('small', null, who), h('strong', { class: ev.value === puzzle.target ? 'hit' : '' }, String(ev.value)),
        h('small', null, path.length + ' floor' + (path.length === 1 ? '' : 's')));
      // pool
      DP.clear(poolEl);
      const used = new Set(path.map((f) => f.idx));
      const build = canBuild();
      puzzle.pool.forEach((n, idx) => {
        poolEl.appendChild(h('button', {
          class: 'dp-btn toe-num' + (used.has(idx) ? ' used' : ''),
          disabled: !build || used.has(idx),
          'aria-label': 'block ' + n, onclick: () => pickBlock(idx),
        }, String(n)));
      });
      opBtns.forEach((b, i) => { b.disabled = !build; b.classList.toggle('on', pendingOp === E.OPS[i]); });
      undoBtn.disabled = clearBtn.disabled = !build || !floors.length;
      const proving = phase === 'prove' && holder === me;
      submitBtn.classList.toggle('dp-hidden', !proving);
      giveBtn.classList.toggle('dp-hidden', !proving);
      // declaration
      const mine = state.players[me];
      const canCall = (phase === 'think' || phase === 'challenge') && !!mine && !mine.safe && holder !== me;
      declBtns.forEach((b, i) => { b.disabled = !canCall || (bid != null && i + 1 >= bid); });
      declEl.classList.toggle('dp-hidden', phase === 'prove' || phase === 'reveal' || (client && phase === 'idle'));
      // LAN: a remote prover streams their tower to the host so everyone can watch it grow
      if (client && proving) {
        const s = JSON.stringify(floors);
        if (s !== lastSent) { lastSent = s; room.send('build', floors.slice()); }
      }
      if (hostNet) pushViews();
    }

    let phaseFn = () => '';
    function setPhase(text) { phaseFn = typeof text === 'function' ? text : () => text; phaseEl.textContent = phaseFn(me); }
    function setClock(text) {
      if (clockPill.textContent === text) return;
      clockPill.textContent = text;
      if (hostNet) pushViews();
    }

    // ---------- LAN host: redacted per-seat views ----------
    function viewFor(seat) {
      // the host's own tower is public only while the host proves or reveals it
      let sp = showPath;
      if (!sp && holder === me && (phase === 'prove' || phase === 'reveal')) sp = floors;
      if (seat === holder && phase === 'prove') sp = null;
      return {
        me: seat, rid, goal, round: state.round, over: state.over,
        players: state.players.map((p) => ({ id: p.id, name: p.name, score: p.score, safe: p.safe })),
        // only what is on the table: no par (k) or solution
        puzzle: puzzle ? { base: puzzle.base, pool: puzzle.pool.slice(), target: puzzle.target } : null,
        phase, bid, holder,
        showPath: sp ? sp.map((f) => ({ op: f.op, idx: f.idx })) : null,
        clock: clockPill.textContent, phaseText: phaseFn(seat),
      };
    }
    function pushViews() { seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); }); }

    let reactAt = {};   // pid -> time they may react to the current call
    let decided = {};   // pid -> bid value they already considered
    let callTime = 0, t0 = 0;
    const now = () => (performance.now() - t0) / 1000;

    function placeCall(pid, n) {
      const p = state.players[pid];
      const prev = bid;
      bid = n; holder = pid; callTime = now();
      phase = 'challenge';
      reactAt = {};
      state.players.forEach((q) => { reactAt[q.id] = callTime + 1 + Math.random() * 3; });
      log.add(prev == null ? `${p.name} ${second(pid) ? 'call' : 'calls'} ${n} floor${n === 1 ? '' : 's'}!` : `${p.name} ${second(pid) ? 'undercut' : 'undercuts'}: ${n} floor${n === 1 ? '' : 's'}!`);
      setPhase((v) => (pid === v ? `You hold the call (${n}). Hold on…` : `${p.name} claims ${n}. Undercut with a smaller number, or let them prove it.`));
      render();
    }
    function validCall(pid, n) {
      if (!(phase === 'think' || phase === 'challenge')) return false;
      const p = state.players[pid];
      if (!p || p.safe || holder === pid) return false;
      if (!(Number.isInteger(n) && n >= 1 && n <= E.MAX_DECL)) return false;
      return !(bid != null && n >= bid);
    }
    function humanCall(n) {
      if (session !== my) return;
      if (!validCall(me, n)) return;
      if (client) { room.send('call', n); return; }
      placeCall(me, n);
    }

    function finishProve(kind) {
      if (phase !== 'prove' || !proveResolve) return;
      const r = proveResolve; proveResolve = null; r(kind);
    }

    function onKey(e) {
      if (session !== my) { document.removeEventListener('keydown', onKey); return; }
      if (document.querySelector('.dp-modal-backdrop')) return;
      const k = e.key;
      const opMap = { '+': '+', '-': '-', '*': '×', 'x': '×', 'X': '×', '/': '÷' };
      if (opMap[k]) { pickOp(opMap[k]); e.preventDefault(); return; }
      if (/^[1-9]$/.test(k) && puzzle) {
        const used = new Set(floors.map((f) => f.idx));
        const idx = puzzle.pool.findIndex((n, i) => n === +k && !used.has(i));
        if (idx >= 0) pickBlock(idx);
        return;
      }
      if (k === 'Backspace') { undo(); e.preventDefault(); return; }
      if (k === 'Enter' && phase === 'prove') { finishProve('submit'); e.preventDefault(); }
    }
    document.addEventListener('keydown', onKey);

    // ---------- LAN client: render the host's views, answer its asks ----------
    if (client) {
      const apply = (v) => {
        if (v.rid !== rid) { rid = v.rid; floors = []; pendingOp = null; lastSent = ''; }
        me = v.me; goal = v.goal;
        state = { players: v.players, round: v.round, goal: v.goal, over: v.over };
        puzzle = v.puzzle; phase = v.phase; bid = v.bid; holder = v.holder; showPath = v.showPath;
        clockPill.textContent = v.clock || '';
        phaseEl.textContent = v.phaseText || '';
      };
      phaseEl.textContent = 'Connected. Waiting for ' + room.hostName + ' to start…';
      room.on('view', (v) => { apply(v); render(); });
      room.on('log', (m) => log.add(m));
      room.on('result', (r) => { render(); showNetResult(r, me); });
      room.on('cancel', () => { proveResolve = null; render(); });
      room.onAsk('prove', (v) => {
        apply(v); render();
        const ev = E.evalTower(puzzle, floors);
        if (ev.ok && ev.value === puzzle.target && floors.length <= bid) return { kind: 'auto', floors: floors.slice() };
        return new Promise((res) => { proveResolve = (kind) => res({ kind, floors: floors.slice() }); });
      });
      render();
      return;
    }

    let thinks = {};
    if (hostNet) {
      room.on('call', (fromId, n) => {
        if (session !== my) return;
        const seat = seatIds.indexOf(fromId);
        if (seat > 0 && validCall(seat, n)) placeCall(seat, n);
      });
      room.on('build', (fromId, fl) => {
        if (session !== my || !remoteFloors || phase !== 'prove') return;
        if (seatIds.indexOf(fromId) !== holder) return;
        remoteFloors = cleanFloors(puzzle, fl);
        showPath = remoteFloors;
        render();
      });
      room.onPeer((e) => { if (session === my) log.add(`${e.name} ${e.type === 'leave' ? 'disconnected (a bot covers for them)' : 'reconnected'}.`); });
    }
    // a seat the bot AI plays right now: real bots, plus remote players who dropped
    const botNow = (p) => !p.isHuman || (remote(p.id) && !room.isOnline(seatIds[p.id]));

    async function playRound() {
      state.round++;
      rid = my + '.' + state.round;
      puzzle = E.generatePuzzle();
      floors = []; pendingOp = null; showPath = null; remoteFloors = null;
      bid = null; holder = null; decided = {}; reactAt = {};
      thinks = {};
      E.active(state).forEach((p) => { if (p.id !== me) thinks[p.id] = E.botThink(p, puzzle.k); });
      phase = 'think';
      log.add(`— Round ${state.round}: reach ${puzzle.target} from ${puzzle.base} using [${puzzle.pool.join(', ')}].`);
      setPhase('Think! Find the shortest tower, then call your floor count.');
      t0 = performance.now();
      render();

      while (phase === 'think' || phase === 'challenge') {
        await DP.sleep(150);
        if (session !== my) return 'abort';
        const t = now();
        const bots = E.active(state).filter(botNow);
        if (phase === 'think') {
          setClock('⏱ ' + Math.max(0, Math.ceil(THINK_LIMIT - t)) + 's');
          const ready = bots.filter((p) => thinks[p.id].readyAt <= t).sort((a, b) => thinks[a.id].readyAt - thinks[b.id].readyAt);
          if (ready.length) {
            const b = ready[0];
            placeCall(b.id, E.botOpenBid(b, thinks[b.id], state));
            continue;
          }
          if (t >= THINK_LIMIT) {
            log.add('Nobody called in time. The puzzle is scrapped.');
            phase = 'idle';
            return 'void';
          }
        } else {
          const windowEnd = callTime + WINDOW;
          setClock('⚔ ' + Math.max(0, Math.ceil(windowEnd - t)) + 's');
          let acted = false;
          for (const b of bots) {
            if (b.id === holder || decided[b.id] === bid) continue;
            if (t < Math.max(thinks[b.id].readyAt, reactAt[b.id])) continue;
            decided[b.id] = bid;
            const nb = E.botUndercut(b, thinks[b.id], bid, state.players[holder], state);
            if (nb != null && nb < bid && nb >= 1) { placeCall(b.id, nb); acted = true; break; }
          }
          if (!acted && t >= windowEnd) phase = 'prove';
        }
      }

      // ---------- prove ----------
      const p = state.players[holder];
      const fl = (n) => `${n} floor${n === 1 ? '' : 's'}`;
      let success, path;
      if (p.id === me) {
        setPhase(`Prove it: reach ${puzzle.target} in at most ${fl(bid)}.`);
        log.add(second(p.id) ? `You must prove ${fl(bid)}.` : `${p.name} must prove ${fl(bid)}.`);
        render();
        const ev0 = E.evalTower(puzzle, floors);
        let kind;
        if (ev0.ok && ev0.value === puzzle.target && floors.length <= bid) kind = 'auto';
        else {
          const tmr = DP.timer(PROVE_SEC, null, () => finishProve('time'));
          setClock('🏗 ' + PROVE_SEC + 's');
          const sync = setInterval(() => { setClock('🏗 ' + Math.max(0, tmr.left) + 's'); }, 250);
          kind = await new Promise((res) => { proveResolve = res; });
          tmr.stop(); clearInterval(sync);
        }
        if (session !== my) return 'abort';
        const ev = E.evalTower(puzzle, floors);
        success = ev.ok && ev.value === puzzle.target && floors.length <= bid;
        path = floors.slice();
        phase = 'reveal';
        if (kind === 'time') log.add('Time is up!');
        if (kind === 'give') log.add(second(p.id) ? 'You give up.' : `${p.name} gives up.`);
        log.add(success ? `✅ ${second(p.id) ? 'You' : p.name} built it: ${fmtPath(puzzle, path)}.` : `❌ ${second(p.id) ? 'You' : p.name} did not reach ${puzzle.target} in ${bid}.`);
      } else if (remote(p.id) && room.isOnline(seatIds[p.id])) {
        // a remote player proves on their own device; the host keeps the clock and checks the tower
        const id = seatIds[p.id];
        remoteFloors = []; showPath = remoteFloors;
        setPhase((v) => (v === p.id ? `Prove it: reach ${puzzle.target} in at most ${fl(bid)}.` : `${p.name} is building ${fl(bid)}…`));
        log.add(`${p.name} must prove ${fl(bid)}.`);
        render();
        const end = performance.now() + PROVE_SEC * 1000;
        setClock('🏗 ' + PROVE_SEC + 's');
        const sync = setInterval(() => { setClock('🏗 ' + Math.max(0, Math.ceil((end - performance.now()) / 1000)) + 's'); }, 250);
        let to = null;
        const ans = await Promise.race([
          room.ask(id, 'prove', viewFor(p.id), {
            fallback: () => ({ kind: 'bot', floors: E.botProve(p, thinks[p.id], puzzle, bid).path }),
          }),
          new Promise((res) => { to = setTimeout(() => res({ kind: 'time', floors: remoteFloors.slice() }), PROVE_SEC * 1000 + 1000); }),
        ]);
        clearTimeout(to); clearInterval(sync);
        if (ans && ans.kind === 'time') room.cancelAsks(id);
        if (session !== my) return 'abort';
        path = cleanFloors(puzzle, ans && ans.floors);
        const ev = E.evalTower(puzzle, path);
        success = ev.ok && ev.value === puzzle.target && path.length <= bid;
        phase = 'reveal'; remoteFloors = null; showPath = path;
        const kind = ans && ans.kind;
        if (kind === 'time') log.add('Time is up!');
        if (kind === 'give') log.add(`${p.name} gives up.`);
        if (kind === 'bot') log.add(`${p.name} is offline. A bot finishes the tower.`);
        log.add(success ? `✅ ${p.name} built it: ${fmtPath(puzzle, path)}.` : `❌ ${p.name} did not reach ${puzzle.target} in ${bid}.`);
      } else {
        phase = 'reveal';
        setClock('🏗');
        setPhase(`${p.name} is building ${fl(bid)}…`);
        const pr = E.botProve(p, thinks[p.id], puzzle, bid);
        success = pr.success; path = pr.path;
        showPath = [];
        render();
        await DP.sleep(600);
        for (const f of path) {
          if (session !== my) return 'abort';
          showPath.push(f); render();
          await DP.sleep(650);
        }
        if (session !== my) return 'abort';
        log.add(success ? `✅ ${p.name} built it: ${fmtPath(puzzle, path)}.` : `❌ ${p.name} failed${path.length ? ' (got ' + E.evalTower(puzzle, path).value + ')' : ''}.`);
      }
      E.applyResult(state, p.id, success);
      log.add(`${p.name} ${success ? '+1' : '−1'} → ${p.score} point${Math.abs(p.score) === 1 ? '' : 's'}.`);
      if (!success || path.length > puzzle.k) log.add(`Shortest tower: ${puzzle.k} floors (${fmtPath(puzzle, puzzle.solution)}).`);
      if (p.safe) log.add(`🔓 ${p.name} ${second(p.id) ? 'reach' : 'reaches'} ${goal} and ${second(p.id) ? 'escape' : 'escapes'}!`);
      setPhase((v) => (v === p.id ? (success ? 'You score a point.' : 'You lose a point.') : `${p.name} ${success ? 'scores' : 'loses'} a point.`));
      if (p.id !== me) { showPath = path; }
      render();
      await DP.sleep(p.id === me ? 1200 : 1800);
      return 'done';
    }

    async function loop() {
      while (session === my) {
        const r = await playRound();
        if (r === 'abort' || session !== my) return;
        const mine = state.players[me];
        E.checkOver(state);
        if (hostNet) {
          if (!state.over) continue;
          document.removeEventListener('keydown', onKey);
          phase = 'idle'; setClock(''); setPhase('Game over.'); render();
          const res = {
            safeOrder: state.safeOrder.slice(), loser: state.loser, round: state.round, goal,
            players: state.players.map((q) => ({ name: q.name, score: q.score })),
          };
          room.push('*', 'result', res);
          showNetResult(res, me);
          return;
        }
        if (mine.safe || state.over) {
          document.removeEventListener('keydown', onKey);
          const win = mine.safe || state.loser !== 0;
          const rank = mine.safe ? state.safeOrder.indexOf(0) + 1 : null;
          const scores = state.players.map((q) => `${q.name} ${q.score}`).join(', ');
          DP.showResult({
            win,
            title: win ? 'You escaped!' : 'Locked in the tower',
            text: (win ? (rank ? `You reached ${goal} points ${rank === 1 ? 'first' : 'second'}` : 'You survived the round cap') : 'Both bots escaped before you')
              + ` after ${state.round} rounds. Scores: ${scores}.`,
            onAgain: setup,
          });
          return;
        }
      }
    }

    render();
    loop();
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-tower-of-equations', min: 2, max: SEATS });
    if (!r) return setup();
    room = r;
    if (room.role === 'host') setup(); else start();
  })();
})();
