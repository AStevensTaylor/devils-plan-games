(function () {
  'use strict';
  const { h } = DP;
  const E = window.HexagonEngine;
  const ROUNDS = 12;
  const ANSWER_SECONDS = 25;
  const MEMO_SECONDS = { easy: 75, normal: 50, hard: 35 };
  const SVGNS = 'http://www.w3.org/2000/svg';

  const RULES = `
<p><b>Goal:</b> memorise a board of 19 hidden numbers, then score more points than your opponent by finding <b>three hexagons in a straight row</b> whose numbers add up to the announced <b>target</b>.</p>
<h3>Setup</h3>
<ul>
<li>The board is a big hexagon made of 19 tiles labelled <b>A</b> to <b>S</b>. Each tile hides a number from 1 to 9 (repeats allowed).</li>
<li><b>Memorise phase:</b> all numbers are shown at once for a limited time (75 s on Easy, 50 s on Normal, 35 s on Hard). Tap <i>I'm ready</i> to start early. Then every tile is turned face-down.</li>
<li>A <b>line</b> is any 3 neighbouring tiles in a straight row, in any of the three directions (27 lines in total).</li>
</ul>
<h3>Each round</h3>
<ul>
<li>A target number is announced. At least one unclaimed line always adds up to it, and there may be several.</li>
<li>The <b>first player</b> (this alternates every round) has ${ANSWER_SECONDS} seconds to select 3 tiles and <b>Submit</b>, or <b>Pass</b>. Running out of time counts as a pass.</li>
<li><b>Correct</b> (an unclaimed straight line with the right sum): <b>+1 point</b>. You claim that line, its 3 numbers are briefly shown to both players, and the round ends.</li>
<li><b>Wrong sum</b>: <b>−1 point</b>, and no numbers are shown.</li>
<li>After a wrong answer or a pass, the other player gets <b>one steal attempt</b> at the same target, with the same +1 / −1 stakes.</li>
<li>If neither player gets it, one correct line is shown and <b>burned</b>: nobody scores it, and it can't be used again.</li>
<li>Claimed lines are drawn on the board in the owner's colour. A claimed line can't score again, though its tiles can be part of other lines.</li>
</ul>
<h3>End of the game</h3>
<ul>
<li>After ${ROUNDS} rounds, the higher score wins.</li>
<li>If the scores are tied, the game goes to <b>sudden death</b>: play continues round by round, and the first round that ends with someone ahead decides it. If every line gets used up while the scores are still tied, the game is a draw.</li>
</ul>
<h3>Modes</h3>
<ul>
<li><b>vs AI:</b> the bot studies the board too, but its memory is imperfect. It may misremember or forget tiles, and it only answers when it's fairly sure. Difficulty changes both the memorise time and how good the bot's memory is.</li>
<li><b>Pass &amp; play:</b> two people share one device and take turns as Player 1 and Player 2.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap tiles to select or deselect them. Selecting a 4th tile drops the oldest one. Submit becomes active once your 3 tiles form a legal line.</li>
<li>Keyboard: letters <b>A–S</b> toggle tiles, <b>Enter</b> submits, <b>Backspace</b> clears, and <b>-</b> passes.</li>
</ul>
<h3>House rules</h3>
<p>The show only gave the core idea: memorise 19 hidden numbers and name three tiles that hit a target. These details were filled in for this version: numbers 1–9, the straight-line requirement, alternating first turns with one steal attempt, −1 for a wrong answer, burned lines when nobody answers, ${ROUNDS} rounds, sudden death on a tie, the time limits, and the bot's memory model.</p>`;

  const app = DP.mount({ id: 's1-hexagon', rules: RULES });

  let gen = 0;
  let keyHandler = null;
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (keyHandler) keyHandler(e);
  });

  let settings = { mode: 'ai', level: 'normal' };
  let room = null;    // DPNet room for network play (null = this device only)
  let netGame = 0;    // host: bumps each new network game so clients can reset per-game UI

  // ---------- Setup screen ----------
  function start() {
    gen++;
    keyHandler = null;
    DP.clear(app.main);
    const optRow = (label, key, opts) => {
      const row = h('div', { class: 'hx-opts', role: 'group', 'aria-label': label });
      const paint = () => Array.from(row.children).forEach((b) => {
        const on = b.dataset.v === settings[key];
        b.classList.toggle('primary', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      opts.forEach(([v, text]) => row.appendChild(h('button', {
        class: 'dp-btn', dataset: { v }, onclick: () => { settings[key] = v; paint(); levelWrap.classList.toggle('dp-hidden', settings.mode !== 'ai'); },
      }, text)));
      paint();
      return h('div', { class: 'dp-stack hx-optblock' }, h('div', { class: 'dp-muted dp-small' }, label), row);
    };
    const levelWrap = optRow('Difficulty', 'level', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]);
    levelWrap.classList.toggle('dp-hidden', settings.mode !== 'ai');
    app.main.appendChild(h('div', { class: 'dp-card dp-stack hx-setup' },
      h('h2', null, 'Hexagon'),
      h('p', { class: 'dp-muted' }, 'Memorise 19 hidden numbers, then find three tiles in a straight row that hit the target. Wrong answers cost a point.'),
      optRow('Mode', 'mode', [['ai', 'vs AI'], ['pnp', 'Pass & play']]),
      levelWrap,
      h('button', { class: 'dp-btn primary block', onclick: () => begin() }, 'Start')));
  }

  // ---------- Game ----------
  /**
   * begin(net): net is undefined for local play (vs AI / pass & play, unchanged),
   * 'host' for the network host (runs the engine) or 'client' (renders the host's views).
   */
  function begin(net) {
    const myGen = ++gen;
    const isNet = net === 'host' || net === 'client';
    const isClient = net === 'client';
    const vsAI = !isNet && settings.mode === 'ai';
    const botName = vsAI ? DP.botNames(1)[0] : null;
    let names = isNet ? (isClient ? [room.hostName || 'Host', room.me.name || 'You'] : room.players.slice(0, 2).map((p) => p.name))
      : vsAI ? ['You', botName] : ['Player 1', 'Player 2'];
    const seatIds = net === 'host' ? room.players.slice(0, 2).map((p) => p.id) : [];
    let me = isClient ? 1 : 0; // the seat shown on this screen (network play; the host is seat 0)
    const remote = (p) => net === 'host' && seatIds[p] !== 'host';
    const isHuman = (p) => !vsAI || p === 0;
    const blankView = () => ({
      round: 0, rounds: ROUNDS, scores: [0, 0], active: null, lineOwner: E.LINES.map(() => null),
      wrongThisRound: [], roundOver: true, target: null, attempt: 0, over: false, winner: null, nums: E.CELLS.map(() => null),
    });
    let s = isClient ? blankView() : E.createGame({ rounds: ROUNDS, names });
    // bots[p]: the AI for seat p. In network play, remote seats get one as a disconnect fallback.
    const bots = [null, null];
    if (vsAI) bots[1] = E.createBot(s, settings.level);
    if (net === 'host') [0, 1].forEach((p) => { if (remote(p)) bots[p] = E.createBot(s, 'normal'); });
    const anyBot = () => bots.filter(Boolean);
    const memoSeconds = MEMO_SECONDS[vsAI ? settings.level : 'normal'];
    const gameNo = net === 'host' ? ++netGame : 0;

    // UI state (no hidden numbers live in the DOM unless revealed)
    let revealAll = false;
    let reveal = new Set();
    let sel = [];
    let flashWrong = [];
    let inputOpen = false;
    let timerSlot = h('span');
    let resolveHuman = null;
    let netPrompt = null;     // host: what clients see in the prompt while the host is deciding
    let memoTimer = null;     // host: memorise countdown (its remaining time goes into views)
    let ready = [false, false];
    let waitingForHost = isClient;
    const dispName = (p) => (isNet && p === me ? names[p] + ' (you)' : names[p]);

    DP.clear(app.main);
    const pills = {
      round: h('span', { class: 'dp-pill' }),
      s0: h('span', { class: 'dp-pill hx-p0' }),
      s1: h('span', { class: 'dp-pill hx-p1' }),
    };
    const status = h('div', { class: 'dp-status' }, pills.round, pills.s0, pills.s1, timerSlot);
    const targetEl = h('div', { class: 'hx-target' });
    const promptEl = h('div', { class: 'hx-prompt' });
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'hx-board');
    svg.setAttribute('viewBox', '-134 -124 268 248');
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', 'Hexagon board');
    const btnSubmit = h('button', { class: 'dp-btn primary', onclick: () => submit() }, 'Submit');
    const btnClear = h('button', { class: 'dp-btn', onclick: () => { sel = []; render(); } }, 'Clear');
    const btnPass = h('button', { class: 'dp-btn', onclick: () => humanDone({ type: 'pass' }) }, 'Pass');
    const btnReady = h('button', { class: 'dp-btn primary block' }, "I'm ready");
    const actions = h('div', { class: 'hx-actions' }, btnClear, btnPass, btnSubmit);
    const hint = h('div', { class: 'dp-small dp-muted hx-hint' });
    const logWrap = h('div');
    const log = DP.log(logWrap);
    if (net === 'host') { const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    app.main.appendChild(h('div', { class: 'dp-stack hx-game' }, status, targetEl, promptEl, svg, hint, actions, btnReady, logWrap));

    const S = 30, SQ3 = Math.sqrt(3);
    const center = (c) => [S * SQ3 * (c.q + c.r / 2), S * 1.5 * c.r];
    const hexPoints = (cx, cy) => {
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i - 30);
        pts.push((cx + (S - 1.5) * Math.cos(a)).toFixed(2) + ',' + (cy + (S - 1.5) * Math.sin(a)).toFixed(2));
      }
      return pts.join(' ');
    };
    const svgEl = (tag, attrs) => {
      const el = document.createElementNS(SVGNS, tag);
      Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
      return el;
    };

    function selectionState() {
      if (sel.length !== 3) return { ok: false, msg: sel.length ? `Select ${3 - sel.length} more tile${sel.length === 2 ? '' : 's'}.` : 'Select 3 tiles in a straight row.' };
      const li = E.findLine(sel);
      if (li < 0) return { ok: false, msg: 'Those 3 tiles are not a straight row of neighbours.' };
      if (s.lineOwner[li] !== null) return { ok: false, msg: 'That line has already been used.' };
      if (s.wrongThisRound.indexOf(li) >= 0) return { ok: false, msg: 'That line was already guessed wrong this round.' };
      return { ok: true, msg: 'Line ' + sel.map((i) => E.CELLS[i].label).join('-') + ' ready to submit.' };
    }

    function render() {
      pills.round.textContent = s.round === 0 ? 'Memorise' : (s.round > ROUNDS ? 'Sudden death ' + (s.round - ROUNDS) : 'Round ' + s.round + '/' + ROUNDS);
      pills.s0.textContent = dispName(0) + ': ' + s.scores[0];
      pills.s1.textContent = dispName(1) + ': ' + s.scores[1];
      pills.s0.classList.toggle('hx-active', s.active === 0);
      pills.s1.classList.toggle('hx-active', s.active === 1);

      // board
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      const selSet = new Set(sel);
      E.CELLS.forEach((c) => {
        const [x, y] = center(c);
        const shown = revealAll || reveal.has(c.id);
        const cls = ['hx-cell'];
        if (selSet.has(c.id)) cls.push('sel');
        if (flashWrong.indexOf(c.id) >= 0) cls.push('wrong');
        if (shown) cls.push('shown');
        if (inputOpen) cls.push('clickable');
        const g = svgEl('g', {
          class: cls.join(' '),
          tabindex: inputOpen ? '0' : '-1',
          role: 'button',
          'aria-pressed': selSet.has(c.id) ? 'true' : 'false',
          'aria-label': 'Tile ' + c.label + (shown ? ', ' + s.nums[c.id] : ''),
        });
        g.appendChild(svgEl('polygon', { points: hexPoints(x, y) }));
        const lab = svgEl('text', { x: x, y: shown ? y - 13 : y + 1, class: shown ? 'hx-lab small' : 'hx-lab' });
        lab.textContent = c.label;
        g.appendChild(lab);
        if (shown) {
          const num = svgEl('text', { x: x, y: y + 9, class: 'hx-num' });
          num.textContent = String(s.nums[c.id]);
          g.appendChild(num);
        }
        g.addEventListener('click', () => toggle(c.id));
        g.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); toggle(c.id); } });
        svg.appendChild(g);
      });
      const drawLine = (li, cls) => {
        const L = E.LINES[li];
        const [x1, y1] = center(E.CELLS[L[0]]);
        const [x2, y2] = center(E.CELLS[L[2]]);
        svg.appendChild(svgEl('line', { x1, y1, x2, y2, class: 'hx-line ' + cls }));
      };
      s.lineOwner.forEach((o, li) => {
        if (o === null) return;
        drawLine(li, o === 'burned' ? 'burned' : 'own' + o);
      });
      if (!s.roundOver) s.wrongThisRound.forEach((li) => drawLine(li, 'miss'));

      // target / prompt / controls
      if (waitingForHost) {
        targetEl.innerHTML = '';
        targetEl.appendChild(h('span', { class: 'dp-muted' }, 'Waiting for ' + (room.hostName || 'the host') + '…'));
      } else if (s.round === 0) {
        targetEl.innerHTML = '<span class="dp-muted">Memorise the board</span>';
      } else {
        targetEl.innerHTML = '';
        targetEl.appendChild(h('span', { class: 'dp-muted' }, 'Target'));
        targetEl.appendChild(h('strong', null, String(s.target)));
      }
      const st = selectionState();
      hint.textContent = inputOpen ? st.msg : '';
      actions.classList.toggle('dp-hidden', !inputOpen && s.round === 0);
      btnSubmit.disabled = !(inputOpen && st.ok);
      btnClear.disabled = !(inputOpen && sel.length);
      btnPass.disabled = !inputOpen;
      btnReady.classList.toggle('dp-hidden', s.round !== 0 || waitingForHost);
      if (isNet) {
        btnReady.disabled = ready[me];
        btnReady.textContent = ready[me] ? 'Waiting for ' + names[1 - me] + '…' : "I'm ready";
      }
      if (net === 'host') seatIds.forEach((id, p) => { if (remote(p)) room.push(id, 'view', viewFor(p)); });
    }

    /** Everything seat p may see: public state plus only the numbers currently face-up for everyone. */
    function viewFor(p) {
      const vis = (i) => revealAll || reveal.has(i);
      return {
        game: gameNo,
        s: {
          round: s.round, rounds: s.rounds, scores: s.scores.slice(), active: s.active,
          lineOwner: s.lineOwner.slice(), wrongThisRound: s.wrongThisRound.slice(), roundOver: s.roundOver,
          target: s.target, attempt: s.attempt, over: s.over, winner: s.winner,
          nums: s.nums.map((n, i) => (vis(i) ? n : null)),
        },
        names: names.slice(), me: p,
        revealAll, reveal: Array.from(reveal), flashWrong: flashWrong.slice(),
        prompt: netPrompt != null ? netPrompt : promptEl.textContent,
        promptCls: netPrompt != null ? 'hx-prompt hx-p' + s.active : promptEl.className,
        memoLeft: memoTimer ? Math.max(0, memoTimer.left) : null,
        ready: ready.slice(),
      };
    }

    function toggle(id) {
      if (!inputOpen) return;
      const i = sel.indexOf(id);
      if (i >= 0) sel.splice(i, 1);
      else { sel.push(id); if (sel.length > 3) sel.shift(); }
      render();
    }
    function submit() {
      if (!inputOpen || !selectionState().ok) return;
      humanDone({ type: 'answer', cells: sel.slice() });
    }
    function humanDone(action) {
      if (!inputOpen || !resolveHuman) return;
      const r = resolveHuman;
      resolveHuman = null;
      r(action);
    }
    keyHandler = (e) => {
      if (myGen !== gen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (s.round === 0 && e.key === 'Enter') { btnReady.click(); e.preventDefault(); return; }
      if (!inputOpen) return;
      const k = e.key.toUpperCase();
      const idx = E.LABELS.indexOf(k);
      if (k.length === 1 && idx >= 0) { toggle(idx); e.preventDefault(); }
      else if (e.key === 'Enter') { submit(); e.preventDefault(); }
      else if (e.key === 'Backspace') { sel = []; render(); e.preventDefault(); }
      else if (e.key === '-') { humanDone({ type: 'pass' }); e.preventDefault(); }
    };

    function setTimer(t) {
      DP.clear(timerSlot);
      if (t) timerSlot.appendChild(t.el);
    }

    function humanTurn(p) {
      return new Promise((resolve) => {
        sel = [];
        inputOpen = true;
        const steal = s.attempt === 1;
        promptEl.textContent = (vsAI || isNet ? 'Your' : names[p] + ', your') + (steal ? ' steal attempt' : ' turn') + ': find 3 in a row adding up to ' + s.target + '.';
        promptEl.className = 'hx-prompt hx-p' + p;
        if (net === 'host') netPrompt = names[p] + (steal ? ' is considering a steal…' : ' is thinking…');
        const t = DP.timer(ANSWER_SECONDS, null, () => humanDone({ type: 'pass', timeout: true }));
        setTimer(t);
        resolveHuman = (a) => { t.stop(); setTimer(null); inputOpen = false; sel = []; netPrompt = null; resolve(a); };
        render();
      });
    }

    /** Network host: ask a remote seat for its move. A drop uses the bot; a stalled client times out as a pass. */
    async function askRemote(p) {
      const clean = (a) => {
        if (a && a.type === 'answer' && Array.isArray(a.cells) && a.cells.length === 3 &&
          a.cells.every((c) => Number.isInteger(c) && c >= 0 && c < E.CELLS.length)) return { type: 'answer', cells: a.cells.slice() };
        return { type: 'pass', timeout: !!(a && a.timeout) };
      };
      let timer = null;
      const timeout = new Promise((res) => { timer = setTimeout(() => res('timeout'), (ANSWER_SECONDS + 6) * 1000); });
      const ans = await Promise.race([room.ask(seatIds[p], 'turn', viewFor(p), { fallback: () => E.botDecide(bots[p], s, p) }), timeout]);
      clearTimeout(timer);
      if (ans === 'timeout') { room.cancelAsks(seatIds[p]); return { type: 'pass', timeout: true }; }
      return clean(ans);
    }

    const L = (cells) => cells.map((i) => E.CELLS[i].label).join('-');

    async function play() {
      // ---- memorise ----
      revealAll = true;
      render();
      log.add(vsAI ? `Memorise the board! ${botName} is studying it too.` : 'Both players: memorise the board!');
      promptEl.textContent = 'Study the numbers. They will be hidden when the timer runs out.';
      await new Promise((resolve) => {
        const t = DP.timer(memoSeconds, null, () => resolve());
        setTimer(t);
        if (net === 'host') {
          // Network: the board hides when the timer runs out or when every player is ready.
          memoTimer = t;
          const mark = (p) => {
            if (myGen !== gen || s.round !== 0 || ready[p]) return;
            ready[p] = true;
            render();
            if (ready.every(Boolean)) { t.stop(); resolve(); }
          };
          btnReady.onclick = () => mark(me);
          room.on('ready', (fromId) => { const p = seatIds.indexOf(fromId); if (p >= 0) mark(p); });
          render();
        } else {
          btnReady.onclick = () => { t.stop(); resolve(); };
        }
      });
      if (myGen !== gen) return;
      memoTimer = null;
      setTimer(null);
      revealAll = false;
      log.add('The tiles are now face-down.');
      // the 'starter' plays first in round 1
      log.add(names[s.starter] + ' answers first in round 1.');

      while (!s.over) {
        const r = E.startRound(s);
        if (!r) break;
        anyBot().forEach(E.botDecay);
        log.add((r.suddenDeath ? 'Sudden death! ' : '') + 'Round ' + r.round + ': target ' + r.target + '.');
        promptEl.textContent = 'New target: ' + r.target;
        promptEl.className = 'hx-prompt';
        render();
        targetEl.classList.remove('dp-pop'); void targetEl.offsetWidth; targetEl.classList.add('dp-pop');
        await DP.sleep(900);
        if (myGen !== gen) return;

        while (!s.roundOver) {
          const p = s.active;
          let action;
          if (remote(p)) {
            promptEl.textContent = names[p] + (s.attempt === 1 ? ' is considering a steal…' : ' is thinking…');
            promptEl.className = 'hx-prompt hx-p' + p;
            render();
            action = await askRemote(p);
          } else if (isHuman(p)) {
            action = await humanTurn(p);
          } else {
            promptEl.textContent = names[p] + (s.attempt === 1 ? ' is considering a steal…' : ' is thinking…');
            promptEl.className = 'hx-prompt hx-p' + p;
            render();
            await DP.sleep(1300 + Math.random() * 1500);
            action = E.botDecide(bots[p], s, p);
          }
          if (myGen !== gen) return;
          const ev = E.act(s, p, action);
          const who = names[p];
          if (ev.kind === 'correct') {
            log.add(`✅ ${who} named ${L(ev.cells)} = ${ev.target}. +1 point.`);
            promptEl.textContent = `${who} found it! ${L(E.LINES[ev.line])} adds up to ${ev.target}.`;
          } else if (ev.kind === 'wrong') {
            log.add(`❌ ${who} named ${L(ev.cells)}: wrong. −1 point.`);
            promptEl.textContent = `${who} named ${L(ev.cells)}: wrong!`;
            anyBot().forEach((b) => E.botNoteWrong(b, ev.target, ev.cells));
          } else {
            log.add(`⏭ ${who} ${action.timeout ? 'ran out of time' : 'passed'}.`);
            promptEl.textContent = `${who} ${action.timeout ? 'ran out of time' : 'passed'}.`;
          }
          if (ev.kind === 'wrong') {
            flashWrong = ev.cells.slice();
            render();
            await DP.sleep(1100);
            flashWrong = [];
          }
          const shownLine = ev.kind === 'correct' ? ev.line : (ev.burned != null ? ev.burned : -1);
          if (shownLine >= 0) {
            if (ev.burned != null) {
              log.add(`Nobody got it. One answer was ${L(E.LINES[ev.burned])}, which is now burned.`);
              promptEl.textContent = `Nobody got it. ${L(E.LINES[ev.burned])} was an answer.`;
            }
            anyBot().forEach((b) => E.botSee(b, s, E.LINES[shownLine]));
            reveal = new Set(E.LINES[shownLine]);
            render();
            await DP.sleep(2600);
            reveal = new Set();
          } else {
            render();
            await DP.sleep(600);
          }
          if (myGen !== gen) return;
          render();
        }
      }
      if (myGen !== gen) return;
      inputOpen = false;
      revealAll = true;
      render();
      promptEl.textContent = 'Game over. The board is revealed.';
      if (isNet) render();
      const sc = names[0] + ' ' + s.scores[0] + ' – ' + s.scores[1] + ' ' + names[1];
      log.add('Final score: ' + sc + '.');
      await DP.sleep(1200);
      if (myGen !== gen) return;
      if (isNet) {
        room.push('*', 'result', { winner: s.winner, sc });
        showNetResult(s.winner, sc);
      } else if (vsAI) {
        if (s.winner === 'draw') DP.showResult({ win: false, title: 'Draw', text: 'Every line was used up with the scores tied. ' + sc + '.', onAgain: start });
        else DP.showResult({ win: s.winner === 0, title: s.winner === 0 ? 'You win the final!' : botName + ' wins', text: sc + '.', onAgain: start });
      } else {
        DP.showResult({ title: s.winner === 'draw' ? 'Draw' : names[s.winner] + ' wins!', text: sc + '.', onAgain: start });
      }
    }
    function showNetResult(winner, sc) {
      const again = () => {
        if (room.role === 'host') begin('host');
        else DP.toast('Waiting for ' + (room.hostName || 'the host') + ' to start the next game…');
      };
      if (winner === 'draw') DP.showResult({ win: false, title: 'Draw', text: 'Every line was used up with the scores tied. ' + sc + '.', onAgain: again });
      else DP.showResult({ win: winner === me, title: winner === me ? 'You win the final!' : names[winner] + ' wins', text: sc + '.', onAgain: again });
    }

    // ---- network client: render the host's views and answer its asks with the same board UI ----
    function client() {
      let curGame = null;
      let clientMemo = null;
      let resultOpen = false;
      const stopMemo = () => { if (clientMemo) { clientMemo.stop(); clientMemo = null; setTimer(null); } };
      const apply = (v) => {
        if (v.game !== curGame) {
          // a new game from the host: drop the previous result dialog and per-game UI
          curGame = v.game;
          stopMemo();
          if (resultOpen) { document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); resultOpen = false; }
        }
        waitingForHost = false;
        s = v.s; names = v.names; me = v.me;
        revealAll = !!v.revealAll; reveal = new Set(v.reveal || []); flashWrong = v.flashWrong || [];
        ready = v.ready || [false, false];
        if (!inputOpen) { promptEl.textContent = v.prompt || ''; promptEl.className = v.promptCls || 'hx-prompt'; }
        if (s.round === 0 && v.memoLeft != null && !clientMemo) { clientMemo = DP.timer(v.memoLeft, null, null); setTimer(clientMemo); }
        if (s.round !== 0) stopMemo();
      };
      btnReady.onclick = () => {
        if (waitingForHost || s.round !== 0 || ready[me]) return;
        ready[me] = true;
        room.send('ready', {});
        render();
      };
      promptEl.textContent = 'Connected. Waiting for ' + (room.hostName || 'the host') + ' to start…';
      render();
      room.on('view', (v) => { apply(v); render(); });
      room.on('log', (m) => log.add(m));
      room.on('cancel', () => { if (resolveHuman) humanDone({ type: 'pass' }); });
      room.on('result', (r) => { resultOpen = true; showNetResult(r.winner, r.sc); });
      room.onAsk('turn', (v) => { apply(v); return humanTurn(v.me); });
    }

    if (isClient) client();
    else play();
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-hexagon', min: 2, max: 2 });
    if (!r) return start();               // this device only: unchanged local game
    room = r;
    begin(room.role === 'host' ? 'host' : 'client');
  })();
})();
