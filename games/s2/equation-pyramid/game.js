(function () {
  'use strict';
  const { h } = DP;
  const E = window.EquationPyramidEngine;
  const ROUNDS = 6, ROUND_SEC = 90;
  const S = E.SCORE;

  const RULES = `
<p><strong>Goal:</strong> outscore your opponent by finding three-tile equations that hit the target number. This is a 1-on-1 match against a bot. In LAN play, 2 to 4 people race on the same pyramid, each on their own device.</p>
<h3>Setup</h3>
<ul>
<li>Each round, 10 triangular tiles form a pyramid (rows of 1, 2, 3 and 4). Each tile has an <strong>operator</strong> (+, −, ×, ÷) and a <strong>number</strong> from 1 to 9. Tiles are labelled A–J.</li>
<li>A <strong>target number</strong> is shown. Every round's target has between ${E.MIN_SOLUTIONS} and ${E.MAX_SOLUTIONS} valid answers.</li>
<li>The match is ${ROUNDS} rounds of ${ROUND_SEC} seconds each, played in real time. You and the bot search at the same time.</li>
</ul>
<h3>Making an equation</h3>
<ul>
<li>Pick <strong>3 different tiles in order</strong>. The equation is: first tile's number, then the second tile's operator and number, then the third tile's operator and number.</li>
<li>The <strong>first tile's operator is ignored</strong>.</li>
<li>Normal precedence applies: <strong>× and ÷ are done before + and −</strong>. For example, tiles <code>+2</code>, <code>+3</code>, <code>×4</code> make 2 + 3 × 4 = 14. Fractions in between are fine, but the final result must equal the target exactly.</li>
<li>An answer is a <strong>set of 3 tiles</strong>. Once anyone claims a set, the same three tiles in any order count as a repeat.</li>
</ul>
<h3>Scoring</h3>
<ul>
<li>Correct, new answer: <strong>+${S.correct}</strong>.</li>
<li>Wrong answer, or a set that has already been claimed: <strong>${S.wrong}</strong>.</li>
<li><strong>Done!</strong> Call this when you think no unclaimed answers are left. If you are right, you get <strong>+${S.doneRight}</strong> and the round ends. If you are wrong, you get <strong>${S.doneWrong}</strong> and you can't call Done again this round. Play continues.</li>
</ul>
<h3>End of a round and the match</h3>
<ul>
<li>A round ends on a correct Done, when every player has used a wrong Done, or when time runs out (no bonus). Missed answers are then revealed.</li>
<li>After ${ROUNDS} rounds the higher score wins. If the scores are tied, sudden-death tiebreak rounds are played (up to 3). If it is still tied after that, the match is a draw.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap tiles to build the equation (tap a selected tile again to remove it). <strong>Submit</strong> claims it, <strong>Clear</strong> resets it, and <strong>Done!</strong> calls Done.</li>
<li>Keyboard: <kbd>A</kbd>–<kbd>J</kbd> pick tiles, <kbd>Backspace</kbd> undo, <kbd>Enter</kbd> submit, <kbd>0</kbd> calls Done.</li>
</ul>
<h3>House rules (gaps in the source filled in)</h3>
<ul>
<li>The source only says "pick 3 of 10 squares and combine them to hit a target". The tile operators, ignoring the first operator, × ÷ precedence, the point values, the Done call, the round count and the timer are all this site's choices.</li>
<li>The calculator never shows your result before you submit. Do the maths in your head, as on the show.</li>
<li>The bot's difficulty sets how fast it finds answers and how often it miscalculates or calls Done too early.</li>
</ul>`;

  const app = DP.mount({ id: 's2-equation-pyramid', rules: RULES });
  let diff = 'normal';
  let session = 0; // increments to cancel stale async loops

  const opClass = (op) => ({ '+': 'add', '-': 'sub', '×': 'mul', '÷': 'div' }[op]);
  const opShow = (op) => (op === '-' ? '−' : op);
  const letters = (idxs) => idxs.map((i) => E.LETTERS[i]).join('');
  const expr = (board, idxs) => E.exprStr(board, idxs).replace(/ - /g, ' − ');

  function setup() {
    session++;
    DP.clear(app.main);
    const btns = Object.keys(E.DIFFICULTY).map((k) => h('button', {
      class: 'dp-btn' + (k === diff ? ' on' : ''),
      onclick: () => { diff = k; setup(); },
    }, E.DIFFICULTY[k].label));
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-card dp-stack' },
        h('h2', { style: { margin: 0 } }, 'Equation Pyramid'),
        h('p', { class: 'dp-muted', style: { margin: 0 } }, `Race a bot to find 3-tile equations that hit the target. ${ROUNDS} rounds, ${ROUND_SEC}s each. × and ÷ come before + and −, and the first tile's operator is ignored.`),
        h('div', { class: 'dp-small dp-muted' }, 'Opponent difficulty'),
        h('div', { class: 'ep-diff' }, btns),
        h('button', { class: 'dp-btn primary block', onclick: start }, 'Start match'),
        h('button', { class: 'dp-btn ghost block', onclick: () => app.showRules() }, 'Read the rules'))));
  }

  // ---------- network state ----------
  let room = null;      // DPNet room in LAN play
  let seatIds = [];     // DPNet player id per seat ('host' = this device on the host)
  let me = 0;           // seat shown on this screen
  let hostAct = null;   // host: current match's action handler (seat, action)
  const offlineSince = new Map(); // host: player id -> time they dropped
  const remote = (i) => !!room && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)]);

  /** Only accept 3 distinct integer tile indexes 0..9 (remote input is untrusted). */
  function cleanIdxs(a) {
    if (!Array.isArray(a) || a.length !== 3) return null;
    const out = a.map(Number);
    if (out.some((i) => !Number.isInteger(i) || i < 0 || i > 9) || new Set(out).size !== 3) return null;
    return out;
  }

  /**
   * Builds the match screen. Renders a plain view object (see viewFor) so host and clients share one renderer.
   * handlers: { submit(idxs), done() }
   */
  function makeUI(handlers) {
    DP.clear(app.main);
    const roundPill = h('span', { class: 'dp-pill' });
    const targetPill = h('span', { class: 'dp-pill accent ep-target' });
    const scoreSlot = h('span', { class: 'ep-scores' });
    const timerSlot = h('span');
    const status = h('div', { class: 'dp-status' }, roundPill, targetPill, scoreSlot, timerSlot);
    const pyr = h('div', { class: 'ep-pyr' });
    const tray = h('div', { class: 'ep-tray', 'aria-live': 'polite' });
    const clearBtn = h('button', { class: 'dp-btn', onclick: () => { sel = []; render(); } }, 'Clear');
    const submitBtn = h('button', { class: 'dp-btn primary', onclick: () => doSubmit() }, 'Submit');
    const doneBtn = h('button', { class: 'dp-btn', onclick: () => doDone() }, 'Done!');
    const found = h('div', { class: 'ep-found' });
    const logWrap = h('div');
    const log = DP.log(logWrap);
    app.main.appendChild(h('div', { class: 'dp-stack' }, status, pyr, tray,
      h('div', { class: 'ep-actions' }, clearBtn, submitBtn, doneBtn),
      h('div', { class: 'dp-small dp-muted' }, 'Claimed answers'), found, logWrap));

    let sel = [];
    let tiles = [];
    let view = null;
    let builtFor = null;
    const live = () => !!view && view.live;
    const label = (i) => (view.local || i !== view.me ? view.names[i] : view.names[i] + ' (you)');

    function buildPyramid(board) {
      DP.clear(pyr);
      tiles = [];
      let i = 0;
      for (const n of E.ROW_SIZES) {
        const row = h('div', { class: 'ep-row' });
        for (let c = 0; c < n; c++, i++) {
          const idx = i, t = board[idx];
          const btn = h('button', {
            class: 'ep-tile', 'aria-label': `Tile ${E.LETTERS[idx]}: ${opShow(t.op)} ${t.n}`,
            onclick: () => toggle(idx),
          }, h('span', { class: 'ep-in' },
            h('span', { class: 'ep-op ' + opClass(t.op) }, opShow(t.op)),
            h('span', { class: 'ep-n' }, String(t.n)),
            h('span', { class: 'ep-letter' }, E.LETTERS[idx])));
          tiles.push(btn); row.appendChild(btn);
        }
        pyr.appendChild(row);
      }
    }

    function toggle(idx) {
      if (!live()) return;
      const at = sel.indexOf(idx);
      if (at >= 0) sel.splice(at, 1);
      else if (sel.length < 3) sel.push(idx);
      else { sel[2] = idx; }
      render();
    }

    function doSubmit() {
      if (!live() || sel.length !== 3) return;
      const idxs = sel.slice();
      sel = [];
      handlers.submit(idxs);
      render();
    }

    function doDone() {
      if (!live() || view.doneUsed[view.me]) return;
      handlers.done();
    }

    function render(v) {
      if (v) {
        view = v;
        const key = v.match + ':' + v.roundNo;
        if (key !== builtFor && v.board.length) { builtFor = key; sel = []; buildPyramid(v.board); }
      }
      if (!view || !view.board.length) return;
      const roundLive = live();
      tiles.forEach((b, i) => {
        const at = sel.indexOf(i);
        b.classList.toggle('sel', at >= 0);
        const old = b.querySelector('.ep-badge'); if (old) old.remove();
        if (at >= 0) b.appendChild(h('span', { class: 'ep-badge' }, String(at + 1)));
        b.disabled = !roundLive;
      });
      DP.clear(tray);
      for (let k = 0; k < 3; k++) {
        const i = sel[k];
        if (k > 0) tray.appendChild(h('span', { class: 'ep-opsym' }, i != null ? opShow(view.board[i].op) : '?'));
        tray.appendChild(h('span', { class: 'ep-slot' + (i != null ? ' filled' : '') }, i != null ? String(view.board[i].n) : '·'));
      }
      tray.appendChild(h('span', null, '= ' + view.target + ' ?'));
      submitBtn.disabled = !roundLive || sel.length !== 3;
      clearBtn.disabled = !roundLive || !sel.length;
      doneBtn.disabled = !roundLive || !!view.doneUsed[view.me];
      DP.clear(found);
      if (!view.claimed.length) found.appendChild(h('span', { class: 'dp-small dp-muted' }, 'None yet'));
      for (const c of view.claimed) {
        found.appendChild(h('span', { class: 'dp-pill ' + (c.p === view.me ? 'mine' : 'theirs') },
          view.names[c.p] + ': ' + expr(view.board, c.ord) + ' (' + letters(c.ord) + ')'));
      }
      roundPill.textContent = view.tiebreak ? `Tiebreak ${view.roundNo - view.rounds}` : `Round ${view.roundNo}/${view.rounds}`;
      DP.clear(targetPill).append('Target', h('b', null, view.target != null ? String(view.target) : '–'));
      DP.clear(scoreSlot);
      view.names.forEach((n, i) => scoreSlot.appendChild(
        h('span', { class: 'dp-pill ' + (i === view.me ? 'good' : 'bad') }, `${label(i)} ${view.scores[i]}`)));
    }

    const my = session;
    document.onkeydown = (e) => {
      if (my !== session || !live() || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.dp-modal-backdrop')) return;
      const k = e.key.toUpperCase();
      const li = E.LETTERS.indexOf(k);
      if (k.length === 1 && li >= 0) { toggle(li); e.preventDefault(); }
      else if (e.key === 'Backspace') { sel.pop(); render(); e.preventDefault(); }
      else if (e.key === 'Enter') { doSubmit(); e.preventDefault(); }
      else if (e.key === '0') { doDone(); e.preventDefault(); }
    };

    return {
      render, log,
      setTimer(el) { DP.clear(timerSlot); if (el) timerSlot.appendChild(el); },
    };
  }

  function start() { runMatch(false); }

  /** One match. net=false: local game vs a bot (unchanged). net=true: LAN host, every seat a human. */
  function runMatch(net) {
    const my = ++session;
    let names, botName = null;
    if (net) {
      names = room.players.map((p) => p.name);
      seatIds = room.players.map((p) => p.id);
    } else {
      botName = DP.botNames(1)[0];
      names = ['You', botName];
      seatIds = ['host', null];
    }
    me = 0;
    const g = E.createGame({ rounds: ROUNDS, roundSec: ROUND_SEC, names });
    const ui = makeUI({ submit: (idxs) => act(0, { type: 'submit', idxs }), done: () => act(0, { type: 'done' }) });
    const log = ui.log;
    if (net) { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }

    let timer = null;
    let roundLive = false;
    let endsAt = 0;

    const humanSeat = (p) => (net ? true : p === 0);
    /** Seats the bot drives: the local opponent, or a LAN player who has been offline for 10+ seconds. */
    const botSeat = (p) => {
      if (!net) return p === 1;
      if (!remote(p) || room.isOnline(seatIds[p])) return false;
      const t = offlineSince.get(seatIds[p]);
      return t == null || Date.now() - t > 10000;
    };

    /** Redacted snapshot for seat p: the board, target, claimed answers and scores. Never the solution list. */
    function viewFor(p) {
      const r = g.round;
      return {
        match: my, me: p, names: names.slice(), local: !net,
        rounds: g.rounds, roundNo: g.roundNo, tiebreak: E.isTiebreak(g),
        scores: g.players.map((x) => x.score),
        board: r ? r.board.map((t) => ({ op: t.op, n: t.n })) : [],
        target: r ? r.target : null,
        claimed: r ? [...r.claimed].map(([k, q]) => ({ p: q, ord: r.solutions.get(k).slice() })) : [],
        doneUsed: r ? r.doneUsed.slice() : names.map(() => false),
        live: roundLive,
        left: roundLive ? Math.max(0, Math.round((endsAt - Date.now()) / 1000)) : 0,
      };
    }
    function show() {
      ui.render(viewFor(0));
      if (net) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
    }
    /** Toast for the human at seat p (this screen or their own device). */
    function tell(p, msg) {
      if (p === 0) DP.toast(msg);
      else if (remote(p)) room.push(seatIds[p], 'toast', msg);
    }

    function describe(p, idxs, res) {
      const who = names[p];
      const e = expr(g.round.board, idxs) + ' [' + letters(idxs) + ']';
      const sign = (d) => (d > 0 ? '+' + d : String(d));
      if (res.kind === 'correct') return `${who}: ${e} = ${g.round.target}. Correct (${sign(res.delta)})`;
      if (res.kind === 'repeat') return `${who}: ${e}, already claimed (${sign(res.delta)})`;
      return `${who}: ${e} = ${E.ratStr(res.value)}, wrong (${sign(res.delta)})`;
    }

    function afterAction() {
      show();
      if (g.round.ended) finishRound();
    }

    /** Every action from every seat (this screen, a LAN device or a bot) goes through here. */
    function act(p, a) {
      if (my !== session || !roundLive || !g.round || g.round.ended) return;
      if (a.type === 'submit') {
        const idxs = cleanIdxs(a.idxs);
        if (!idxs) return;
        const res = E.submit(g, p, idxs);
        if (res.kind === 'closed' || res.kind === 'invalid') return;
        log.add(describe(p, idxs, res));
        if (humanSeat(p)) tell(p, res.kind === 'correct' ? 'Correct! +1' : res.kind === 'repeat' ? 'Already claimed. −1' : `That makes ${E.ratStr(res.value)}. −1`);
        if (res.kind === 'correct') names.forEach((_, q) => { if (q !== p && humanSeat(q)) tell(q, `${names[p]} found one: ${expr(g.round.board, idxs)}`); });
      } else if (a.type === 'done') {
        if (g.round.doneUsed[p]) return;
        const res = E.callDone(g, p);
        const you = !net && p === 0;
        if (res.kind === 'doneRight') log.add(you ? `You call Done! Correct, nothing is left (+${S.doneRight}).` : `${names[p]} calls Done! Correct${net ? ', nothing is left' : ''} (+${S.doneRight}).`);
        else if (res.kind === 'doneWrong') {
          log.add(you ? `You call Done! Wrong, answers remain (${S.doneWrong}).` : `${names[p]} calls Done! Wrong, answers remain (${S.doneWrong}).`);
          if (humanSeat(p)) tell(p, 'Not done: answers remain. −1');
          names.forEach((_, q) => { if (q !== p && humanSeat(q)) tell(q, `${names[p]} called Done too early!`); });
        }
      } else return;
      afterAction();
    }
    hostAct = net ? act : null;

    async function botLoop(roundNo, p) {
      const mind = E.newBotMind();
      while (my === session && roundLive && g.roundNo === roundNo) {
        await DP.sleep(1000);
        if (my !== session || !roundLive || g.roundNo !== roundNo) return;
        if (document.querySelector('.dp-modal-backdrop')) continue; // paused while a dialog is open
        if (!botSeat(p)) continue;
        const a = E.botTick(g, p, mind, diff);
        if (a.type === 'submit' || a.type === 'done') act(p, a);
      }
    }

    function nextRound() {
      if (my !== session) return;
      E.startRound(g);
      roundLive = true;
      endsAt = Date.now() + g.roundSec * 1000;
      if (timer) timer.stop();
      timer = DP.timer(g.roundSec, null, () => {
        if (my !== session || !roundLive) return;
        log.add('Time is up.');
        E.endRound(g, 'time');
        afterAction();
      });
      ui.setTimer(timer.el);
      log.add(`${E.isTiebreak(g) ? 'Tiebreak round' : 'Round ' + g.roundNo}: target ${g.round.target}.`);
      show();
      names.forEach((_, p) => { if (net ? remote(p) : p === 1) botLoop(g.roundNo, p); });
    }

    async function finishRound() {
      if (!roundLive) return;
      roundLive = false;
      if (timer) timer.stop();
      show();
      const r = g.round;
      const missed = [...r.solutions].filter(([k]) => !r.claimed.has(k)).map(([, ord]) => expr(r.board, ord) + ' [' + letters(ord) + ']');
      const why = { done: 'Someone called Done correctly.', time: 'Time ran out.', allDoneUsed: (names.length === 2 ? 'Both players' : 'Every player') + ' called Done too early.' }[r.endReason] || '';
      if (missed.length) log.add('Missed: ' + missed.join(' ; '));
      const scoresHtml = (seat) => '<p>' + names.map((n, i) => {
        const t = DP.esc(n + (net && i === seat ? ' (you)' : '')) + ' ' + g.players[i].score;
        return i === seat ? '<strong>' + t + '</strong>' : t;
      }).join(' · ') + '</p>';
      const html = `<p>${DP.esc(why)}</p><p>Answers found: ${r.claimed.size} of ${r.solutions.size}.</p>` +
        (missed.length ? `<p>Missed answers:</p><ul>${missed.map((m) => `<li><code>${DP.esc(m)}</code></li>`).join('')}</ul>` : '');
      await DP.sleep(500);
      if (my !== session) return;
      const tieNote = !g.over && g.roundNo >= g.rounds ? '<p>Scores are tied: sudden-death tiebreak round!</p>' : '';
      const title = (E.isTiebreak(g) ? 'Tiebreak' : 'Round ' + g.roundNo) + ' over';
      if (net) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'round', { title, html: html + scoresHtml(i) + tieNote, over: g.over }); });
      await DP.modal({ title, html: html + scoresHtml(0) + tieNote, dismissable: false,
        buttons: [{ label: g.over ? 'See result' : 'Next round', value: true, primary: true }] });
      if (my !== session) return;
      if (g.over) endGame(); else nextRound();
    }

    function endGame() {
      if (net) {
        const res = { names: names.slice(), scores: g.players.map((p) => p.score), winners: E.winners(g) };
        room.push('*', 'result', res);
        return showNetResult(res, 0);
      }
      const w = E.winners(g);
      const [mine, bot] = g.players.map((p) => p.score);
      if (w.length > 1) {
        DP.showResult({ title: 'Draw', text: `Still tied ${mine}–${bot} after the tiebreaks. Nobody is eliminated this time.`, onAgain: start });
      } else {
        const win = w[0] === 0;
        DP.showResult({ win, title: win ? 'You survive!' : 'Eliminated', text: `Final score: You ${mine}, ${botName} ${bot}.`, onAgain: start });
      }
    }

    log.add(net ? `LAN match: ${names.join(', ')}.` : `Match vs ${botName} (${E.DIFFICULTY[diff].label}).`);
    nextRound();
  }

  // ---------- LAN result (host and clients) ----------
  function showNetResult(res, seat) {
    const order = res.names.map((_, i) => i).sort((a, b) => res.scores[b] - res.scores[a]);
    const rankOf = (i) => 1 + res.scores.filter((s) => s > res.scores[i]).length;
    const list = '<ol class="ep-standings">' + order.map((i) =>
      `<li${i === seat ? ' class="me"' : ''}>${ordinal(rankOf(i))}: ${DP.esc(res.names[i])}${i === seat ? ' (you)' : ''}, ${res.scores[i]} pts</li>`).join('') + '</ol>';
    const tied = res.winners.length > 1;
    const rank = rankOf(seat);
    let o;
    if (tied && res.winners.includes(seat)) o = { title: 'Draw', html: '<p>Still tied for first after the tiebreaks. Nobody is eliminated this time.</p>' + list };
    else {
      const win = !tied && res.winners[0] === seat;
      o = { win, title: win ? 'You win!' : `You placed ${ordinal(rank)}`, html: `<p>${win ? 'You found the most equations.' : DP.esc(res.names[order[0]]) + ' wins.'} You finished ${ordinal(rank)} of ${res.names.length}.</p>` + list };
    }
    o.onAgain = netAgain;
    DP.showResult(o);
  }
  function netAgain() {
    if (room.role === 'host') runMatch(true);
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- LAN host wiring ----------
  function netHost() {
    room.on('submit', (from, idxs) => { const p = seatIds.indexOf(from); if (p > 0 && hostAct) hostAct(p, { type: 'submit', idxs }); });
    room.on('done', (from) => { const p = seatIds.indexOf(from); if (p > 0 && hostAct) hostAct(p, { type: 'done' }); });
    room.onPeer((e) => {
      if (e.type === 'leave') { offlineSince.set(e.id, Date.now()); DP.toast(`${e.name} disconnected. A bot plays for them if they don't return.`); }
      else { offlineSince.delete(e.id); DP.toast(`${e.name} is back.`); }
    });
    runMatch(true);
  }

  // ---------- LAN client: render the host's views, send taps to the host ----------
  function netClient() {
    session++;
    DP.clear(app.main);
    DPNet.waiting(app.main, `Connected as ${room.me.name}. Waiting for ${room.hostName} to start…`);
    let ui = null, timer = null, timerKey = null, match = null, roundModal = null, lastView = null;
    const pendingLogs = [];
    const closeModal = () => { if (roundModal) { roundModal.remove(); roundModal = null; } };
    const lastBackdrop = () => { const all = document.querySelectorAll('.dp-modal-backdrop'); return all[all.length - 1] || null; };
    room.on('view', (v) => {
      if (!ui || v.match !== match) {
        if (timer) { timer.stop(); timer = null; timerKey = null; }
        closeModal();
        ui = makeUI({ submit: (idxs) => room.send('submit', idxs), done: () => room.send('done') });
        match = v.match;
        pendingLogs.splice(0).forEach((m) => ui.log.add(m));
      }
      me = v.me;
      lastView = v;
      const key = v.match + ':' + v.roundNo;
      if (v.live && key !== timerKey) {
        closeModal();
        if (timer) timer.stop();
        timerKey = key;
        timer = DP.timer(v.left, null, null);
        ui.setTimer(timer.el);
      } else if (!v.live && timer) timer.stop();
      ui.render(v);
    });
    room.on('log', (m) => { if (ui) ui.log.add(m); else pendingLogs.push(m); });
    room.on('toast', (m) => DP.toast(String(m)));
    room.on('round', (r) => {
      if (lastView && lastView.live) return; // stale replay after a reconnect
      closeModal();
      DP.modal({ title: r.title, html: r.html + `<p class="dp-muted">${r.over ? 'Waiting for the final result…' : 'Waiting for ' + DP.esc(room.hostName) + ' to start the next round…'}</p>`,
        buttons: [{ label: 'OK', value: true, primary: true }] }).then(() => { roundModal = null; });
      roundModal = lastBackdrop();
    });
    room.on('result', (res) => { if (lastView && lastView.live) return; closeModal(); showNetResult(res, me); roundModal = lastBackdrop(); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-equation-pyramid', min: 2, max: 4 });
    if (!r) return setup();
    room = r;
    if (room.role === 'host') netHost(); else netClient();
  })();
})();
