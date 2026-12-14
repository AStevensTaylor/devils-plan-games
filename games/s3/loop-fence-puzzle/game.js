(function () {
  'use strict';
  const { h } = DP;
  const E = window.LoopFenceEngine;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const U = 100; // svg units per cell
  const PAD = 36;

  const RULES = `
<p><strong>Goal:</strong> draw one single closed fence loop through the dot grid so that every numbered square
is touched by exactly that many fence segments. Finish before your rivals do: in the show, the last player to finish was exiled.</p>
<h3>Setup</h3>
<ul>
  <li>A grid of dots with some squares numbered 0 to 3. Pick a size: Easy 5×5, Medium 6×6, Hard 7×7.</li>
  <li>Every puzzle is freshly generated and has exactly one solution.</li>
  <li><strong>Race</strong> (the show's format): you and 3 rivals solve the same puzzle at the same time. <strong>Practice</strong>: solo, against the clock only.</li>
</ul>
<h3>Rules of the loop</h3>
<ul>
  <li>Fence segments run horizontally or vertically between neighbouring dots.</li>
  <li>All segments must join into <strong>one</strong> loop: no branches, no crossings, no loose ends, no second loop.</li>
  <li>A number tells how many of the 4 sides of that square are fence. Unnumbered squares can have any count.</li>
</ul>
<h3>Controls</h3>
<ul>
  <li><strong>Tap</strong> near a gap between two dots to draw or erase a fence segment. <strong>Drag</strong> to paint several in one stroke.</li>
  <li>Switch to <strong>✕ mode</strong> (or right-click on desktop) to mark gaps that definitely have no fence. ✕ marks are notes only.</li>
  <li><strong>Undo</strong> reverts the last stroke. <strong>Clear</strong> wipes the board (it can be undone).</li>
  <li>Keyboard: arrow keys move the square cursor; <kbd>W</kbd>/<kbd>A</kbd>/<kbd>S</kbd>/<kbd>D</kbd> toggle the top/left/bottom/right side of that square
  (hold <kbd>Shift</kbd> for ✕); <kbd>X</kbd> switches mode; <kbd>U</kbd> or <kbd>Ctrl+Z</kbd> undoes.</li>
  <li>The puzzle is checked automatically: the moment your loop is complete and every number is satisfied, you are done.</li>
</ul>
<h3>Scoring and end</h3>
<ul>
  <li>Race: your finishing place among the 4 players counts. Finish in places 1 to 3 and you survive (win). If all 3 rivals finish before you, you are exiled (lose) and the game ends right away.</li>
  <li>Practice: solve the puzzle to win. Your best time per size is saved on this device.</li>
  <li>Giving up counts as a loss.</li>
</ul>
<h3>House rules</h3>
<ul>
  <li>Rivals are simulated. Each one has a hidden solving speed, and harder puzzles (bigger, fewer numbers, more guessing needed) take them longer. You only learn a rival's time when they finish.</li>
  <li>Assists: numbers turn red when they have too many fence segments, dots turn red when 3 or more segments meet, and satisfied numbers fade. These only flag certain mistakes; they never reveal the answer.</li>
  <li>The show used one handcrafted puzzle. Here every game is a new generated puzzle with a unique solution.</li>
</ul>`;

  const app = DP.mount({ id: 's3-loop-fence-puzzle', rules: RULES });

  let G = null; // current game state
  let lastSetup = { mode: 'race', diff: 'easy' };
  // LAN play: room is the DPNet room (null in local play). G.net holds the race state:
  //   host:   { role:'host', round, diff, puzzle, seats:[{id|null, name, bot, time, done, gaveUp, t, progress}], ended }
  //   client: { role:'client', round, me, seats (redacted, from the host's view), answer, resolve }
  let room = null;
  let netRound = 0;
  let lobbyRound = -1;  // client: latest "host is choosing" round seen
  let shownResult = -1; // client: round whose result was already shown
  const NET_SEATS = 4; // the show raced 4 players; bots fill seats up to 4

  function fmt(sec) { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  function bestKey(diff) { return 'dp-loopfence-best:' + diff; }
  function getBest(diff) { try { const v = parseInt(localStorage.getItem(bestKey(diff)), 10); return isNaN(v) ? null : v; } catch (e) { return null; } }
  function setBest(diff, t) { try { localStorage.setItem(bestKey(diff), String(t)); } catch (e) { /* ignore */ } }

  function teardown() {
    if (G) { G.over = true; if (G.tick) clearInterval(G.tick); }
    document.removeEventListener('keydown', onKey);
    G = null;
  }

  // ---------------- Setup screen ----------------
  function setup() {
    teardown();
    DP.clear(app.main);
    let mode = lastSetup.mode, diff = lastSetup.diff;
    const modeRow = h('div', { class: 'dp-row lf-choice' });
    const diffRow = h('div', { class: 'dp-row lf-choice' });
    const bestEl = h('p', { class: 'dp-muted dp-small' });
    function paint() {
      DP.clear(modeRow); DP.clear(diffRow);
      [['race', '🏁 Race vs 3 rivals'], ['practice', '🧩 Practice (solo)']].forEach(([k, label]) => {
        modeRow.appendChild(h('button', { class: 'dp-btn' + (mode === k ? ' on' : ''), 'aria-pressed': String(mode === k), onclick: () => { mode = k; paint(); } }, label));
      });
      Object.values(E.DIFFS).forEach((d) => {
        diffRow.appendChild(h('button', { class: 'dp-btn' + (diff === d.key ? ' on' : ''), 'aria-pressed': String(diff === d.key), onclick: () => { diff = d.key; paint(); } }, d.label + ' ' + d.w + '×' + d.h));
      });
      const b = getBest(diff);
      bestEl.textContent = b != null ? 'Your best ' + E.DIFFS[diff].label + ' time: ' + fmt(b) : 'No best time yet for this size.';
    }
    paint();
    app.main.appendChild(h('div', { class: 'dp-stack lf-setup' },
      h('div', { class: 'dp-card dp-stack' },
        h('p', null, 'Draw one closed fence loop so each number shows how many of its sides are fenced. In a race, the last to finish is exiled.'),
        h('h3', null, 'Mode'), modeRow,
        h('h3', null, 'Size'), diffRow,
        bestEl,
        h('button', { class: 'dp-btn primary block', onclick: () => { lastSetup = { mode, diff }; start(mode, diff); } }, 'Start'))));
  }

  // ---------------- Game ----------------
  function start(mode, diff, net) {
    teardown();
    DP.clear(app.main);
    const puzzle = net ? net.puzzle : E.generate(diff);
    const names = net ? [] : mode === 'race' ? DP.botNames(3) : [];
    const rivals = net ? [] : E.botTimes(puzzle, names, diff).map((b) => ({ name: b.name, time: b.time, done: false })); // times stay in memory only
    G = {
      mode, diff, puzzle, rivals, net: net || null,
      edges: new Uint8Array(E.edgeCount(puzzle.w, puzzle.h)),
      undo: [], drawMode: 'line', cursor: { r: 0, c: 0 }, showCursor: false,
      startAt: net && net.startAt ? net.startAt : Date.now(), over: false, finishedOrder: [], stroke: null,
    };

    const status = h('div', { class: 'dp-status' });
    const timePill = h('span', { class: 'dp-pill accent' }, '⏱ 0:00');
    const modePill = h('span', { class: 'dp-pill' }, (net ? 'LAN race · ' + net.seats.length + ' players' : mode === 'race' ? 'Race' : 'Practice') + ' · ' + E.DIFFS[diff].label);
    const rivalWrap = h('div', { class: 'dp-row lf-rivals' });
    status.appendChild(h('div', { class: 'dp-row' }, timePill, modePill));
    if (net) {
      G.youPill = h('span', { class: 'dp-pill accent' });
      G.noteEl = h('div', { class: 'dp-small dp-muted' }, 'Solve it before the others. The last to finish is exiled.');
      status.appendChild(h('div', { class: 'dp-row' }, G.youPill));
      status.appendChild(G.noteEl);
    }
    status.appendChild(rivalWrap);

    const svg = document.createElementNS(SVGNS, 'svg');
    const W = puzzle.w * U + PAD * 2, H = puzzle.h * U + PAD * 2;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'lf-board');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Puzzle grid');
    const boardWrap = h('div', { class: 'lf-board-wrap' }, svg);

    const modeBtn = h('button', { class: 'dp-btn', onclick: () => setDrawMode(G.drawMode === 'line' ? 'x' : 'line') });
    const undoBtn = h('button', { class: 'dp-btn', onclick: doUndo }, '↶ Undo');
    const clearBtn = h('button', { class: 'dp-btn', onclick: doClear }, 'Clear');
    const quitBtn = h('button', { class: 'dp-btn ghost', onclick: giveUp }, 'Give up');
    const controls = h('div', { class: 'lf-controls' }, modeBtn, undoBtn, clearBtn, quitBtn);

    const log = DP.log();
    G.log = log; G.svg = svg; G.timePill = timePill; G.rivalWrap = rivalWrap; G.modeBtn = modeBtn; G.undoBtn = undoBtn;

    app.main.appendChild(h('div', { class: 'dp-stack lf-wrap' }, status, boardWrap, controls, log.el));

    if (net) log.add('LAN race started on a ' + puzzle.w + '×' + puzzle.h + ' grid with ' + net.seats.length + ' players. Do not finish last!');
    else log.add(mode === 'race'
      ? 'Race started on a ' + puzzle.w + '×' + puzzle.h + ' grid. Rivals: ' + names.join(', ') + '. Do not finish last!'
      : 'Practice started on a ' + puzzle.w + '×' + puzzle.h + ' grid. Good luck.');

    bindBoard(svg);
    document.addEventListener('keydown', onKey);
    setDrawMode('line');
    renderRivals();
    render();
    const g = G;
    G.tick = setInterval(() => onTick(g), 250);
  }

  function elapsed() { return (Date.now() - G.startAt) / 1000; }

  function onTick(g) {
    if (g !== G) return;
    if (g.net) return netTick(g);
    if (g.over) return;
    const t = elapsed();
    g.timePill.textContent = '⏱ ' + fmt(t);
    let changed = false;
    for (const r of g.rivals) {
      if (!r.done && t >= r.time) {
        r.done = true; changed = true;
        g.finishedOrder.push(r.name);
        const place = g.finishedOrder.length;
        g.log.add('🏁 ' + r.name + ' completed the loop in ' + fmt(r.time) + ' (place ' + place + ').');
        DP.toast(r.name + ' finished! (' + place + ')');
      }
    }
    if (changed) renderRivals();
    if (g.mode === 'race' && g.rivals.length && g.rivals.every((r) => r.done)) {
      finish(false);
    }
  }

  function renderRivals() {
    DP.clear(G.rivalWrap);
    if (G.net) return renderNetSeats();
    for (const r of G.rivals) {
      G.rivalWrap.appendChild(h('span', { class: 'dp-pill' + (r.done ? ' good' : '') }, r.done ? '✔ ' + r.name + ' ' + fmt(r.time) : '✎ ' + r.name));
    }
  }

  function setDrawMode(m) {
    G.drawMode = m;
    G.modeBtn.textContent = m === 'line' ? '✏️ Line mode' : '✕ mode';
    G.modeBtn.classList.toggle('on', m === 'x');
    G.modeBtn.setAttribute('aria-pressed', String(m === 'x'));
  }

  // ---------------- Input ----------------
  function svgPoint(svg, ev) {
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const x = (ev.clientX - rect.left) * vb.width / rect.width;
    const y = (ev.clientY - rect.top) * vb.height / rect.height;
    return { x: (x - PAD) / U, y: (y - PAD) / U };
  }

  function edgeAt(pt) {
    const { w, h: hh } = G.puzzle;
    if (pt.x < -0.45 || pt.y < -0.45 || pt.x > w + 0.45 || pt.y > hh + 0.45) return -1;
    // nearest horizontal edge
    const hr = DP.clamp(Math.round(pt.y), 0, hh), hc = DP.clamp(Math.floor(pt.x), 0, w - 1);
    const dh = Math.abs(pt.y - hr) + Math.max(0, hc - pt.x, pt.x - (hc + 1));
    const vc = DP.clamp(Math.round(pt.x), 0, w), vr = DP.clamp(Math.floor(pt.y), 0, hh - 1);
    const dv = Math.abs(pt.x - vc) + Math.max(0, vr - pt.y, pt.y - (vr + 1));
    return dh <= dv ? E.hEdge(w, hh, hr, hc) : E.vEdge(w, hh, vr, vc);
  }

  function bindBoard(svg) {
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    svg.addEventListener('pointerdown', (ev) => {
      if (!G || G.over) return;
      ev.preventDefault();
      const e = edgeAt(svgPoint(svg, ev));
      if (e < 0) return;
      const mode = (ev.button === 2 || G.drawMode === 'x') ? 'x' : 'line';
      const target = E.toggle(G.edges[e], mode);
      G.stroke = { target, touched: new Set(), changes: [] };
      try { svg.setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
      G.showCursor = false;
      paintEdge(e);
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!G || !G.stroke || G.over) return;
      const pt = svgPoint(svg, ev);
      const e = edgeAt(pt);
      if (e < 0) return;
      // only paint when the pointer is reasonably close to the edge line itself
      const [a, b] = E.edgeDots(G.puzzle.w, G.puzzle.h, e);
      const mx = (a[1] + b[1]) / 2, my = (a[0] + b[0]) / 2;
      const horiz = E.isHorizontal(G.puzzle.w, G.puzzle.h, e);
      const off = horiz ? Math.abs(pt.y - my) : Math.abs(pt.x - mx);
      if (off > 0.3) return;
      paintEdge(e);
    });
    const end = () => { if (G && G.stroke) endStroke(); };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('lostpointercapture', end);
  }

  function paintEdge(e) {
    const s = G.stroke;
    if (s.touched.has(e)) return;
    s.touched.add(e);
    if (G.edges[e] === s.target) return;
    s.changes.push([e, G.edges[e]]);
    G.edges[e] = s.target;
    render();
  }

  function endStroke() {
    const s = G.stroke; G.stroke = null;
    if (s.changes.length) { G.undo.push(s.changes); afterChange(); }
  }

  function applySingle(e, mode) {
    if (!G || G.over) return;
    const prev = G.edges[e];
    G.edges[e] = E.toggle(prev, mode);
    G.undo.push([[e, prev]]);
    render();
    afterChange();
  }

  function doUndo() {
    if (!G || G.over || !G.undo.length) return;
    const ch = G.undo.pop();
    for (let i = ch.length - 1; i >= 0; i--) G.edges[ch[i][0]] = ch[i][1];
    render();
    afterChange();
  }

  function doClear() {
    if (!G || G.over) return;
    const ch = [];
    G.edges.forEach((v, e) => { if (v) ch.push([e, v]); });
    if (!ch.length) return;
    G.edges.fill(0);
    G.undo.push(ch);
    G.log.add('You cleared the board.');
    render();
    afterChange();
  }

  async function giveUp() {
    if (!G || G.over) return;
    const ok = await DP.confirm('Give up?', '<p>Giving up counts as a loss.</p>');
    if (ok && G && !G.over) { G.log.add('You gave up.'); finish(false, true); }
  }

  function onKey(ev) {
    if (!G || G.over) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    const { w, h: hh } = G.puzzle;
    const k = ev.key;
    const cur = G.cursor;
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (move) {
      ev.preventDefault();
      cur.r = DP.clamp(cur.r + move[0], 0, hh - 1); cur.c = DP.clamp(cur.c + move[1], 0, w - 1);
      G.showCursor = true; render(); return;
    }
    if ((k === 'z' || k === 'Z') && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); doUndo(); return; }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const lower = k.toLowerCase();
    if (lower === 'u') { doUndo(); return; }
    if (lower === 'x') { setDrawMode(G.drawMode === 'line' ? 'x' : 'line'); return; }
    const side = { w: 0, d: 1, s: 2, a: 3 }[lower];
    if (side != null) {
      ev.preventDefault();
      G.showCursor = true;
      const e = E.cellEdges(w, hh, cur.r, cur.c)[side];
      applySingle(e, ev.shiftKey ? 'x' : G.drawMode);
    }
  }

  // ---------------- Rendering ----------------
  function el(tag, attrs, text) {
    const n = document.createElementNS(SVGNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }

  function render() {
    const { puzzle, edges, svg } = G;
    const { w, h: hh, clues } = puzzle;
    const chk = E.check(puzzle, edges);
    const over = new Set(chk.overClues), full = new Set(chk.fullClues);
    const bad = new Set(chk.badDots.map(([r, c]) => r * (w + 1) + c));
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const X = (c) => PAD + c * U, Y = (r) => PAD + r * U;
    // cursor
    if (G.showCursor) {
      svg.appendChild(el('rect', { x: X(G.cursor.c) + 6, y: Y(G.cursor.r) + 6, width: U - 12, height: U - 12, rx: 10, class: 'lf-cursor' }));
    }
    // clues
    for (let r = 0; r < hh; r++) for (let c = 0; c < w; c++) {
      const v = clues[r * w + c]; if (v == null) continue;
      const i = r * w + c;
      const cls = 'lf-clue' + (over.has(i) ? ' over' : full.has(i) ? ' full' : '');
      svg.appendChild(el('text', { x: X(c) + U / 2, y: Y(r) + U / 2, class: cls, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, String(v)));
    }
    // edges
    const n = E.edgeCount(w, hh);
    for (let e = 0; e < n; e++) {
      const st = edges[e]; if (!st) continue;
      const [a, b] = E.edgeDots(w, hh, e);
      if (st === 1) {
        svg.appendChild(el('line', { x1: X(a[1]), y1: Y(a[0]), x2: X(b[1]), y2: Y(b[0]), class: 'lf-line' + (chk.solved ? ' solved' : '') }));
      } else {
        const mx = (X(a[1]) + X(b[1])) / 2, my = (Y(a[0]) + Y(b[0])) / 2, s = 9;
        svg.appendChild(el('path', { d: `M${mx - s} ${my - s}L${mx + s} ${my + s}M${mx + s} ${my - s}L${mx - s} ${my + s}`, class: 'lf-x' }));
      }
    }
    // dots
    for (let r = 0; r <= hh; r++) for (let c = 0; c <= w; c++) {
      svg.appendChild(el('circle', { cx: X(c), cy: Y(r), r: bad.has(r * (w + 1) + c) ? 11 : 7, class: 'lf-dot' + (bad.has(r * (w + 1) + c) ? ' bad' : '') }));
    }
    G.undoBtn.disabled = !G.undo.length;
    G.lastCheck = chk;
  }

  function afterChange() {
    if (!G || G.over) return;
    G.undoBtn.disabled = !G.undo.length;
    if (G.net && G.lastCheck) netProgress(G.lastCheck.lines);
    if (G.lastCheck && G.lastCheck.solved) finish(true);
  }

  // ---------------- End ----------------
  async function finish(solved, gaveUp) {
    if (!G || G.over) return;
    if (G.net) return netFinishLocal(solved, gaveUp);
    const g = G;
    g.over = true;
    clearInterval(g.tick);
    const t = elapsed();
    g.timePill.textContent = '⏱ ' + fmt(t);
    render();
    let win, title, text;
    if (g.mode === 'practice') {
      if (solved) {
        const tt = Math.round(t);
        const best = getBest(g.diff);
        const isBest = best == null || tt < best;
        if (isBest) setBest(g.diff, tt);
        g.log.add('✅ You closed the loop in ' + fmt(tt) + '.');
        win = true; title = 'Loop closed!';
        text = 'You solved the ' + E.DIFFS[g.diff].label + ' puzzle in ' + fmt(tt) + '.' + (isBest ? ' New best time!' : ' Best: ' + fmt(best) + '.');
      } else {
        win = false; title = 'Gave up'; text = 'The puzzle stays unsolved. Try again with a fresh grid.';
      }
    } else if (solved) {
      const place = g.finishedOrder.length + 1;
      g.log.add('✅ You completed the loop in ' + fmt(t) + ' (place ' + place + ').');
      win = place < 4;
      title = win ? 'Safe! Place ' + place + ' of 4' : 'Exiled';
      const others = g.rivals.filter((r) => !r.done).map((r) => r.name);
      text = 'You finished in ' + fmt(t) + '. ' + (place === 1 ? 'You beat every rival.' : 'Ahead of you: ' + g.finishedOrder.join(', ') + '.') +
        (others.length ? ' Still solving: ' + others.join(', ') + '.' : '');
    } else {
      win = false;
      if (gaveUp) { title = 'Exiled'; text = 'You gave up, so you finish last and are exiled.'; }
      else {
        g.log.add('❌ All three rivals finished before you.');
        title = 'Exiled'; text = 'All three rivals closed their loops first (' + g.rivals.map((r) => r.name + ' ' + fmt(r.time)).join(', ') + '). Last place is exiled.';
      }
    }
    await DP.sleep(solved ? 900 : 500);
    if (G !== g) return;
    DP.showResult({ win, title, text, onAgain: setup });
  }

  // ---------------- LAN race ----------------
  // Host-authoritative. The host generates the puzzle and sends each seat only the clues (never the
  // solution, colouring or seed). Every remote seat gets one long-lived 'solve' ask, answered when that
  // player closes the loop or gives up; the host re-checks the submitted board and times it on its own
  // clock. Bots fill empty seats up to 4; their hidden finishing times stay on the host until reached.
  // Progress (number of fence segments drawn) arrives with room.send('progress').

  const myName = () => (room && room.me && room.me.name) || 'You';

  /** Host: pick the size, then start. Clients wait meanwhile. */
  function netSetup() {
    teardown();
    DP.clear(app.main);
    netRound++;
    room.push('*', 'view', { lobby: true, round: netRound, host: myName() });
    let diff = lastSetup.diff;
    const diffRow = h('div', { class: 'dp-row lf-choice' });
    function paint() {
      DP.clear(diffRow);
      Object.values(E.DIFFS).forEach((d) => {
        diffRow.appendChild(h('button', { class: 'dp-btn' + (diff === d.key ? ' on' : ''), 'aria-pressed': String(diff === d.key), onclick: () => { diff = d.key; paint(); } }, d.label + ' ' + d.w + '×' + d.h));
      });
    }
    paint();
    const humans = room.players.length, bots = Math.max(0, NET_SEATS - humans);
    app.main.appendChild(h('div', { class: 'dp-stack lf-setup' },
      h('div', { class: 'dp-card dp-stack' },
        h('h3', null, 'LAN race · room ' + room.code),
        h('p', null, 'Everyone solves the same freshly generated puzzle on their own device. The last to finish is exiled.'),
        h('p', { class: 'dp-small dp-muted' }, 'Players: ' + room.players.map((p, i) => p.name + (i === 0 ? ' (you)' : '')).join(', ') +
          (bots ? ' + ' + bots + ' bot rival' + (bots > 1 ? 's' : '') : '') + '.'),
        h('h3', null, 'Size'), diffRow,
        h('button', { class: 'dp-btn primary block', onclick: () => { lastSetup = { mode: 'race', diff }; startNetHost(diff); } }, 'Start race'))));
  }

  function startNetHost(diff) {
    const round = ++netRound;
    const puzzle = E.generate(diff);
    const seats = room.players.map((p) => ({ id: p.id, name: p.name, bot: false, time: null, done: false, gaveUp: false, t: null, progress: 0 }));
    const botCount = Math.max(0, NET_SEATS - seats.length);
    const taken = new Set(seats.map((s) => s.name));
    const botNames = DP.botNames(botCount + seats.length).filter((n) => !taken.has(n)).slice(0, botCount);
    E.botTimes(puzzle, botNames, diff).forEach((b) => seats.push({ id: null, name: b.name, bot: true, time: b.time, done: false, gaveUp: false, t: null, progress: null }));
    start('race', diff, { role: 'host', round, diff, puzzle, seats, me: 0, ended: false });
    const g = G;
    pushViews(g);
    seats.forEach((s, i) => { if (s.id && s.id !== 'host') askSolve(g, i); });
  }

  /** Everything seat i may see: clues only (no solution/seed), names, who has finished and when, segment counts of humans. */
  function viewFor(g, i) {
    const n = g.net, p = n.puzzle;
    return {
      round: n.round, diff: n.diff, me: i, ended: n.ended, elapsed: (Date.now() - g.startAt) / 1000,
      puzzle: { w: p.w, h: p.h, clues: p.clues, givens: p.givens },
      seats: n.seats.map((s) => ({ name: s.name, human: !!s.id, bot: s.bot, done: s.done, gaveUp: s.gaveUp, t: s.done ? s.t : null, progress: s.id && !s.bot ? s.progress : null })),
    };
  }

  function pushViews(g) {
    if (!g || g !== G || !g.net || g.net.role !== 'host') return;
    g.net.seats.forEach((s, i) => { if (s.id && s.id !== 'host') room.push(s.id, 'view', viewFor(g, i)); });
  }

  function netLog(g, msg) { g.log.add(msg); room.push('*', 'log', msg); }

  function askSolve(g, i) {
    const s = g.net.seats[i];
    room.ask(s.id, 'solve', viewFor(g, i), { fallback: () => ({ dropped: true }) }).then((ans) => onSolveAnswer(g, i, ans));
  }

  function onSolveAnswer(g, i, ans) {
    if (g !== G || g.net.ended) return;
    const s = g.net.seats[i];
    if (s.done || s.gaveUp || s.bot) return;
    const t = (Date.now() - g.startAt) / 1000;
    if (ans && ans.dropped) {
      // Disconnected too long: a bot finishes the puzzle for this seat.
      s.bot = true;
      s.time = Math.max(Math.ceil(t) + 20, E.botTimes(g.net.puzzle, [s.name], g.net.diff)[0].time);
      netLog(g, '📴 ' + s.name + ' disconnected. A bot keeps solving for them.');
    } else if (ans && ans.gaveUp) {
      s.gaveUp = true;
      netLog(g, '🏳 ' + s.name + ' gave up.');
    } else if (ans && ans.solved && Array.isArray(ans.edges) && ans.edges.length === g.edges.length &&
      E.check(g.net.puzzle, Uint8Array.from(ans.edges, (v) => (v === 1 ? 1 : 0))).solved) {
      markDone(g, s, t);
    } else {
      askSolve(g, i); // invalid claim: keep solving
      return;
    }
    renderRivals(); pushViews(g); checkEnd(g);
  }

  function markDone(g, s, t) {
    s.done = true; s.t = t;
    const place = g.net.seats.filter((x) => x.done).length;
    netLog(g, '🏁 ' + s.name + ' completed the loop in ' + fmt(t) + ' (place ' + place + ').');
    DP.toast(s.name + ' finished! (' + place + ')');
  }

  function netTick(g) {
    const t = (Date.now() - g.startAt) / 1000;
    if (!g.net.ended) g.timePill.textContent = '⏱ ' + fmt(t);
    if (g.net.role !== 'host' || g.net.ended) return;
    let changed = false;
    for (const s of g.net.seats) if (s.bot && !s.done && !s.gaveUp && t >= s.time) { markDone(g, s, s.time); changed = true; }
    if (changed) { renderRivals(); pushViews(g); }
    checkEnd(g);
  }

  /** Ends when no human is still solving, or only one player is left solving (they are last). */
  function checkEnd(g) {
    if (g !== G || g.net.ended) return;
    const seats = g.net.seats;
    const active = seats.filter((s) => !s.done && !s.gaveUp);
    const humansSolving = active.some((s) => !s.bot);
    if (humansSolving && active.length > 1) return;
    endNet(g);
  }

  function endNet(g) {
    const n = g.net; n.ended = true;
    clearInterval(g.tick);
    g.over = true; g.stroke = null;
    room.cancelAsks();
    const seats = n.seats.map((s, i) => Object.assign({ seat: i }, s));
    const done = seats.filter((s) => s.done).sort((a, b) => a.t - b.t);
    const projected = seats.filter((s) => !s.done && !s.gaveUp && s.bot).sort((a, b) => a.time - b.time);
    const unfinished = seats.filter((s) => !s.done && !s.gaveUp && !s.bot);
    const gave = seats.filter((s) => s.gaveUp);
    const order = [...done.map((s) => ({ s, status: 'done', t: s.t })), ...projected.map((s) => ({ s, status: 'projected', t: s.time })),
      ...unfinished.map((s) => ({ s, status: 'unfinished', t: null })), ...gave.map((s) => ({ s, status: 'gaveUp', t: null }))];
    const N = order.length;
    const standings = order.map((o, k) => ({ seat: o.s.seat, name: o.s.name, human: !!o.s.id, place: k + 1, status: o.status, t: o.t, exiled: o.status === 'gaveUp' || k + 1 === N }));
    const exiled = standings.filter((x) => x.exiled).map((x) => x.name);
    netLog(g, '⛔ Exiled: ' + exiled.join(', ') + '.');
    renderRivals();
    pushViews(g);
    const res = { round: n.round, standings };
    room.push('*', 'result', res);
    showNetResult(res);
  }

  function standingsHtml(res, me) {
    const line = (x) => {
      const what = x.status === 'done' ? fmt(x.t) : x.status === 'projected' ? 'would need ' + fmt(x.t) : x.status === 'gaveUp' ? 'gave up' : 'did not finish';
      return '<li>' + (x.seat === me ? '<b>' : '') + DP.esc(x.name) + (x.seat === me ? ' (you)</b>' : '') + (x.human ? '' : ' 🤖') +
        ' · ' + DP.esc(what) + (x.exiled ? ' · <b>exiled</b>' : '') + '</li>';
    };
    return '<ol>' + res.standings.map(line).join('') + '</ol>';
  }

  function showNetResult(res) {
    const me = G && G.net ? G.net.me : 0;
    const mine = res.standings.find((x) => x.seat === me);
    if (!mine) return;
    const N = res.standings.length;
    const win = !mine.exiled;
    const title = win ? 'Safe! Place ' + mine.place + ' of ' + N : 'Exiled';
    const head = mine.status === 'gaveUp' ? 'You gave up, so you are exiled.' :
      mine.status === 'done' ? 'You finished in ' + fmt(mine.t) + ' (place ' + mine.place + ' of ' + N + ').' : 'You did not close your loop in time.';
    DP.showResult({ win, title, html: '<p>' + DP.esc(head) + '</p>' + standingsHtml(res, me), onAgain: netAgain });
  }

  function netAgain() {
    if (room.role === 'host') return netSetup();
    if (G && G.net && !G.over) return; // the host already started the next race
    clientWaiting('Waiting for ' + room.hostName + ' to start the next race…');
  }

  function renderNetSeats() {
    const n = G.net;
    const meSeat = n.seats[n.me];
    if (G.youPill && meSeat) {
      G.youPill.textContent = '👤 You: ' + meSeat.name + (meSeat.done ? ' ✔ ' + fmt(meSeat.t) : meSeat.gaveUp ? ' (gave up)' : '');
    }
    if (G.noteEl && meSeat) {
      if (n.ended) G.noteEl.textContent = 'Race over.';
      else if (meSeat.bot && n.role === 'client') G.noteEl.textContent = 'You were disconnected too long, so a bot took over your seat.';
      else if (meSeat.done || meSeat.gaveUp || G.over) G.noteEl.textContent = 'Waiting for the others to finish…';
    }
    n.seats.forEach((s, i) => {
      if (i === n.me) return;
      const human = 'human' in s ? s.human : !!s.id;
      const tag = human && !s.bot ? '' : ' 🤖';
      const label = s.done ? '✔ ' + s.name + tag + ' ' + fmt(s.t) : s.gaveUp ? '🏳 ' + s.name + tag : '✎ ' + s.name + tag + (s.progress != null ? ' · ' + s.progress : '');
      G.rivalWrap.appendChild(h('span', { class: 'dp-pill' + (s.done ? ' good' : s.gaveUp ? ' bad' : '') }, label));
    });
  }

  function netProgress(lines) {
    const n = G.net;
    if (n.role === 'host') {
      const s = n.seats[0];
      if (s.progress !== lines) { s.progress = lines; pushViews(G); }
    } else room.send('progress', { round: n.round, lines });
  }

  /** The local player (host or client) closed the loop or gave up. */
  function netFinishLocal(solved, gaveUp) {
    const g = G, n = g.net;
    g.over = true; g.stroke = null;
    render();
    if (n.role === 'host') {
      const s = n.seats[0];
      if (solved) markDone(g, s, (Date.now() - g.startAt) / 1000);
      else { s.gaveUp = true; netLog(g, '🏳 ' + s.name + ' gave up.'); }
      renderRivals(); pushViews(g); checkEnd(g);
      return;
    }
    const ans = solved ? { solved: true, edges: Array.from(g.edges) } : { gaveUp: true };
    if (solved) g.log.add('✅ Loop closed! Sent to the host.');
    n.answer = ans;
    if (n.resolve) { const r = n.resolve; n.resolve = null; r(ans); }
    renderRivals();
  }

  // ---------- client ----------
  function clientWaiting(text) {
    teardown();
    DP.clear(app.main);
    const box = h('div', { class: 'dp-card' });
    app.main.appendChild(h('div', { class: 'dp-stack lf-setup' },
      h('div', { class: 'dp-row' }, h('span', { class: 'dp-pill accent' }, '👤 You: ' + myName())), box));
    DPNet.waiting(box, text);
  }

  function onClientView(v) {
    if (!v) return;
    if (v.lobby) {
      lobbyRound = v.round;
      clientWaiting('Waiting for ' + (v.host || room.hostName) + ' to choose a puzzle and start…');
      return;
    }
    if (!G || !G.net || G.net.round !== v.round) {
      start('race', v.diff, { role: 'client', round: v.round, diff: v.diff, me: v.me, puzzle: v.puzzle, seats: v.seats, ended: v.ended, startAt: Date.now() - v.elapsed * 1000 });
      return;
    }
    const n = G.net;
    n.seats = v.seats; n.ended = v.ended; n.me = v.me;
    const mine = v.seats[v.me];
    if (mine && mine.bot && !G.over) { G.over = true; G.stroke = null; render(); }
    renderRivals();
  }

  function netClient() {
    clientWaiting('Connected to ' + room.hostName + '. Waiting for the host to start…');
    room.on('view', onClientView);
    room.on('log', (m) => { if (G && G.log) G.log.add(String(m)); });
    room.on('cancel', () => {});
    room.on('result', (res) => {
      if (!res || res.round === shownResult || (G && G.net && G.net.round > res.round) || lobbyRound > res.round) return; // stale replay after reconnect
      shownResult = res.round;
      if (G && G.net && G.net.round === res.round) {
        G.over = true; G.stroke = null; G.net.ended = true; clearInterval(G.tick);
        renderRivals();
      }
      showNetResult(res);
    });
    room.onAsk('solve', (v, ask) => {
      onClientView(v);
      return new Promise((resolve) => {
        if (!G || !G.net || G.net.round !== v.round) return resolve(null);
        if (G.net.answer) return resolve(G.net.answer);
        G.net.resolve = resolve;
      });
    });
  }

  function hostListen() {
    room.on('progress', (id, d) => {
      const g = G;
      if (!g || !g.net || g.net.role !== 'host' || g.net.ended || !d || d.round !== g.net.round) return;
      const s = g.net.seats.find((x) => x.id === id);
      const lines = Number(d.lines);
      if (!s || s.bot || !Number.isFinite(lines)) return;
      s.progress = Math.max(0, Math.min(999, Math.round(lines)));
      renderRivals(); pushViews(g);
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's3-loop-fence-puzzle', min: 2, max: 6 });
    if (!r) return setup();
    room = r;
    if (room.role === 'host') { hostListen(); netSetup(); } else netClient();
  })();
})();
