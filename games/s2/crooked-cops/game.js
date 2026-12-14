(function () {
  'use strict';
  const { h } = DP;
  const E = window.CrookedCopsEngine;
  const CFG = E.CFG;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const TEAM_COLORS = ['#e0303f', '#5aa9ff', '#3fbf7f'];
  const CELL = 50, MARGIN = 30;

  const RULES = `
<p><b>Goal:</b> two <b>thieves</b> race to grab ${CFG.TARGET} hidden loot pieces from a subway map. Nine <b>cops</b> hunt them, but two of the cops are <b>crooked</b> and secretly working for the thieves. You play one seat; the other ten are bots.</p>
<h3>Roles</h3>
<ul>
<li><b>Thieves (A and B):</b> everyone knows they exist, but their positions are secret. They see where all ${CFG.PIECES} pieces are and who the crooked cops are. Together they need <b>${CFG.TARGET} pieces</b> within ${CFG.ROUNDS} rounds.</li>
<li><b>Cops:</b> three teams (Red, Blue, Green) of three, numbered 1–3. Every cop's position is public. They can't see the loot or the thieves.</li>
<li><b>Crooked cops (2):</b> hidden inside two different teams, so one team is clean. They see the thieves' positions every round, know each other, and try to steer the hunt the wrong way without getting caught.</li>
</ul>
<h3>Setup</h3>
<ul>
<li>Pieces are scattered on ${CFG.PIECES} of the ${E.N} stations.</li>
<li>Cops choose their starting stations first, in public. Then each thief secretly picks a start. Thieves can't start on a station with a piece or one occupied by a cop.</li>
</ul>
<h3>Each round</h3>
<ol>
<li><b>Thieves move</b> up to 2 stops along the lines (or stay put). Every station they enter counts as <i>visited</i> this round, and any piece there is picked up. Staying put counts as visiting your own station.</li>
<li><b>Cops act</b> team by team. Red, Blue, Green go first in turn: the starting team rotates every round. Inside a team, cops go in number order. Each cop moves up to 2 stops, then does one thing at the station where they stop:
 <ul>
 <li><b>Investigate:</b> learn, for each thief, the last round they visited this station (round 0 = their starting station), or that they never did. The cop then radios a <b>report</b>, and crooked cops may lie in it.</li>
 <li><b>Arrest:</b> if a thief is standing on this station right now, they are caught. The arrested thief's pieces are lost and they're out of the game. Every arrest attempt, successful or not, is announced to everyone.</li>
 <li>Or just move.</li>
 </ul></li>
<li>After round ${CFG.REVEAL_EVERY}, ${CFG.REVEAL_EVERY * 2} and ${CFG.REVEAL_EVERY * 3}, the thieves' total loot is announced.</li>
</ol>
<p>An arrest by a crooked cop is <b>voided publicly</b>. The thief goes free, but that cop is exposed as crooked, and everyone learns the thief was standing there.</p>
<h3>Game end</h3>
<ul>
<li><b>Thieves win</b> the moment they hold ${CFG.TARGET} pieces between them.</li>
<li><b>Cops win</b> if both thieves are arrested, or if ${CFG.ROUNDS} rounds pass first.</li>
<li>Then every team votes on who among them is crooked, or "None". A cop with votes from a majority of the team (2 of 3) is voted out.</li>
</ul>
<h3>Rewards (for the end screen)</h3>
<ul>
<li>Each successful arrest: +1 piece for every member of the arresting team.</li>
<li>Voting out your team's crooked cop: +1 for each honest teammate.</li>
<li>If the thieves win: +${CFG.WIN_BONUS} for each free thief and each crooked cop who wasn't voted out.</li>
<li>Anyone voted out, honest or crooked, ends with 0 pieces.</li>
</ul>
<h3>How you win</h3>
<ul>
<li><b>Thief:</b> the thieves reach ${CFG.TARGET} pieces, even if you personally were caught.</li>
<li><b>Honest cop:</b> the thieves fail and you aren't voted out.</li>
<li><b>Crooked cop:</b> the thieves win and you aren't voted out.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>Tap stations to build your route one stop at a time. You can also tap a station two stops away to jump straight there. Tap a station already on your route to cut the route back to it. Then press an action button.</li>
<li>Keyboard: Tab to a station and press Enter to tap it. <b>I</b> investigates, <b>A</b> arrests, <b>M</b> moves only, <b>Enter</b> confirms, <b>Backspace</b> resets the route.</li>
<li><b>Heat</b> shades each station by how likely the police (from your team's view) think a thief is standing there. Map tags like <b>A3</b> mean "a report says thief A last visited here in round 3". <b>✗</b> means a report found no trace. A struck-through tag is a report that dispatch threw out because it contradicted other reports.</li>
</ul>
<h3>House rules (filled in for this version)</h3>
<ul>
<li>The show's 176-station subway, 28 pieces, 12-piece target, 10 honest cops and 15 rounds are scaled down to a ${E.N}-station fictional map with ${CFG.PIECES} pieces, a ${CFG.TARGET}-piece target, 7 honest cops and ${CFG.ROUNDS} rounds. Loot totals are announced every ${CFG.REVEAL_EVERY} rounds instead of every 5.</li>
<li>Investigations also show <i>which round</i> each thief last passed, so the clues can be pieced together.</li>
<li><b>Radio delay:</b> teams sit in separate rooms. You see your own team's reports right away, but other teams' reports only arrive in the radio round-up at the end of each round. Arrests are announced immediately.</li>
<li><b>Dispatch:</b> when two reports can't both be true, dispatch throws out the claim from whichever reporter has the worse track record (a coin flip if they're tied) and logs the clash publicly. Honest bots never lie. Crooked bots lie only when the lie fits everything reported so far.</li>
<li>Bot cops vote for a teammate only when that teammate's reports have clashed with others repeatedly. Crooked bots sometimes try to frame an honest teammate.</li>
<li>The prize-pot side mission from the show isn't included.</li>
<li><b>LAN play:</b> 2 to 8 people on their own devices. Each person gets a random secret seat (thief, honest cop or crooked cop) and bots fill the rest. Your seat is shown in the top bar (a cop seat also has a gold ring on the map).</li>
</ul>`;

  const app = DP.mount({ id: 's2-crooked-cops', rules: RULES });

  let gen = 0;
  let st = null;
  let ui = null;
  let role = 'cop';
  let fast = false;
  let heat = false;
  let flushedRound = 0;
  let pending = null; // { mode, resolve, path, sel }
  let radio = {}; // seat -> report lines waiting for the end-of-round radio round-up
  let revealAll = false;
  // ---- LAN play ----
  // Seats: 0 = Thief A, 1 = Thief B, 2..10 = cops 0..8.
  let net = false;        // true on host and clients of a LAN game
  let room = null;        // DPNet room
  let seatPlayer = {};    // host: seat -> DPNet player id ('host' = this device)
  const isHost = () => net && room && room.role === 'host';
  const remoteSeat = (s) => isHost() && seatPlayer[s] != null && seatPlayer[s] !== 'host';
  const seatHuman = (s) => (s < 2 ? st.thieves[s].human : st.cops[s - 2].human) || remoteSeat(s);
  const localSeat = () => (st.humanThief >= 0 ? st.humanThief : 2 + st.humanCop);
  const viewers = () => (isHost() ? Object.keys(seatPlayer).map(Number) : [localSeat()]);
  const seerSeat = (s) => s < 2 || st.cops[s - 2].corrupt;
  const ALL = () => true;

  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (!pending) return;
    const k = e.key.toLowerCase();
    const isStation = e.target && e.target.classList && e.target.classList.contains('cc-st');
    if (pending.mode === 'cop') {
      if (k === 'i') { e.preventDefault(); finishCop('investigate'); }
      else if (k === 'a') { e.preventDefault(); finishCop('arrest'); }
      else if (k === 'm') { e.preventDefault(); finishCop('pass'); }
    } else if (k === 'enter' && !isStation) {
      e.preventDefault(); confirmPending();
    }
    if (k === 'backspace' && pending.path) { e.preventDefault(); pending.path = pending.path.slice(0, 1); render(); }
  });

  const wait = (ms) => DP.sleep(fast ? Math.min(ms, 60) : ms);
  const me = () => (st.humanCop >= 0 ? st.cops[st.humanCop] : null);
  const seesThieves = () => revealAll || st.humanThief >= 0 || (me() && me().corrupt);
  const seesPieces = () => revealAll || st.humanThief >= 0;
  const knowsCrooks = () => revealAll || st.humanThief >= 0 || (me() && me().corrupt);
  const teamName = (t) => CFG.TEAMS[t];
  const copTag = (c) => { const x = st.cops[c]; return x.name + ' (' + teamName(x.team) + ' ' + x.num + ')'; };
  const sl = (s) => String(s + 1);
  // In LAN games the host writes log lines for several viewers, so they can't say "(you)".
  const thiefTag = (t) => 'Thief ' + st.thieves[t].label + (st.thieves[t].human && !net ? ' (you)' : '');

  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    return el;
  }
  const px = (s) => MARGIN + E.STATIONS[s].c * CELL;
  const py = (s) => MARGIN + E.STATIONS[s].r * CELL;

  // ------------------------------------------------------------ Setup screen
  function start() {
    gen++; pending = null; st = null; radio = {};
    DP.clear(app.main);
    const opts = [
      ['cop', 'Honest cop', 'Join a police team. Follow the clues, arrest the thieves, and sniff out the crooked teammate.'],
      ['thief', 'Thief', 'Control Thief A (a bot runs Thief B). Grab loot and stay off the radar.'],
      ['random', 'Random role', 'Could be thief, honest cop, or a crooked cop who must help the thieves without getting caught.'],
    ];
    const box = h('div', { class: 'cc-roles' });
    const paint = () => Array.from(box.children).forEach((b) => b.classList.toggle('primary', b.dataset.v === role));
    if (!['cop', 'thief', 'random'].includes(role)) role = 'cop';
    opts.forEach(([v, t, d]) => box.appendChild(h('button', { class: 'dp-btn', dataset: { v }, onclick: () => { role = v; paint(); } }, t, h('small', null, d))));
    paint();
    app.main.appendChild(h('div', { class: 'dp-card dp-stack cc-setup' },
      h('h2', null, 'Crooked Cops'),
      h('p', { class: 'dp-muted' }, 'Two thieves loot a subway network while nine cops hunt them. Two of the cops are on the take.'),
      h('div', { class: 'dp-muted dp-small' }, 'Choose your role'),
      box,
      h('button', { class: 'dp-btn primary block', onclick: () => {
        let r = role;
        if (r === 'random') { const x = Math.random(); r = x < 0.34 ? 'thief' : x < 0.67 ? 'corrupt' : 'cop'; }
        play(r);
      } }, 'Start game')));
  }

  // ------------------------------------------------------------ Game screen
  function buildUI() {
    DP.clear(app.main);
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.board = h('div', { class: 'cc-board' });
    ui.prompt = h('div', { class: 'cc-prompt' });
    ui.actions = h('div', { class: 'cc-actions' });
    ui.heatBtn = h('button', { class: 'dp-btn small', 'aria-pressed': String(heat), onclick: () => { heat = !heat; ui.heatBtn.setAttribute('aria-pressed', String(heat)); render(); } }, 'Heat');
    ui.fastBtn = h('button', { class: 'dp-btn small', 'aria-pressed': String(fast), onclick: () => { fast = !fast; ui.fastBtn.setAttribute('aria-pressed', String(fast)); } }, 'Fast bots');
    ui.roster = h('div', { class: 'cc-roster' });
    const logWrap = h('div');
    ui.log = DP.log(logWrap);
    ui.log.el.classList.add('cc-log');
    app.main.appendChild(h('div', { class: 'cc-wrap' },
      ui.status,
      ui.board,
      h('div', { class: 'dp-card cc-panel' }, ui.prompt, ui.actions, h('div', { class: 'cc-tools' }, ui.heatBtn, net && !isHost() ? null : ui.fastBtn)),
      logWrap,
      h('details', { class: 'dp-card' }, h('summary', null, 'Players'), ui.roster,
        h('p', { class: 'cc-legend' }, 'Gold ring = you. Dashed ring = known crooked cop. ◆ = loot (thieves only).'))));
  }

  function log(msg, cls) {
    if (!ui) return;
    ui.log.add(msg);
    if (cls) ui.log.el.lastChild.className = cls;
  }

  function visibleReport(rep) {
    if (st.humanThief >= 0) return true;
    if (rep.round <= flushedRound) return true;
    return st.cops[rep.cop].team === me().team;
  }

  function renderStatus() {
    DP.clear(ui.status);
    const pills = [];
    pills.push(h('span', { class: 'dp-pill accent' }, 'Round ' + Math.max(st.round, 0) + '/' + CFG.ROUNDS));
    let roleTxt;
    if (st.humanThief >= 0) roleTxt = 'You: Thief ' + st.thieves[st.humanThief].label + (st.thieves[st.humanThief].arrested ? ' (caught)' : '');
    else roleTxt = 'You: ' + teamName(me().team) + ' ' + me().num + (me().corrupt ? ' · crooked' : ' · cop');
    pills.push(h('span', { class: 'dp-pill' }, roleTxt));
    if (seesThieves()) pills.push(h('span', { class: 'dp-pill good' }, 'Loot ' + E.piecesHeld(st) + '/' + CFG.TARGET));
    else {
      const last = st.reveals[st.reveals.length - 1];
      pills.push(h('span', { class: 'dp-pill' }, 'Loot ' + (last ? last.total + ' (R' + last.round + ')' : '?') + '/' + CFG.TARGET));
    }
    const caught = st.thieves.filter((t) => t.arrested).length;
    if (caught) pills.push(h('span', { class: 'dp-pill bad' }, caught + ' caught'));
    pills.forEach((p) => ui.status.appendChild(p));
  }

  function renderRoster() {
    DP.clear(ui.roster);
    for (let t = 0; t < 3; t++) {
      const row = h('div', null, h('b', { class: 't' + t }, teamName(t) + ': '));
      st.cops.filter((c) => c.team === t).forEach((c, i) => {
        if (i) row.appendChild(document.createTextNode(' · '));
        const crook = c.exposed || (knowsCrooks() && c.corrupt);
        row.appendChild(h('span', { class: c.human ? 'me' : null }, c.num + ' ' + c.name + (crook ? ' 🎭' : '')));
      });
      ui.roster.appendChild(row);
    }
    ui.roster.appendChild(h('div', null, h('b', null, 'Thieves: '), st.thieves.map((t) => t.label + ' ' + t.name + (net && t.human ? ' (you)' : '') + (t.arrested ? ' (caught)' : '')).join(' · ')));
  }

  function renderBoard() {
    const W = (E.COLS - 1) * CELL + MARGIN * 2, H = (E.ROWS - 1) * CELL + MARGIN * 2;
    const root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'group', 'aria-label': 'Subway map' });
    root.appendChild(svg('rect', { class: 'cc-bg', x: 2, y: 2, width: W - 4, height: H - 4, rx: 14 }));
    for (const L of E.LINES) {
      const pts = L.stations.map((s) => px(s) + ',' + py(s)).join(' ');
      root.appendChild(svg('polyline', { points: pts, fill: 'none', stroke: L.color, 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.75 }));
    }
    // heat
    let heatVals = null;
    if (heat && st.round >= 0) {
      const team = st.humanThief >= 0 ? null : me().team;
      const M = E.getModel(st, team);
      heatVals = new Array(E.N).fill(0);
      for (const th of st.thieves) {
        if (th.arrested) continue;
        const d = M.thieves[th.idx].end[st.round];
        if (d) for (let s = 0; s < E.N; s++) heatVals[s] = Math.max(heatVals[s], d[s]);
      }
    }
    // tags: latest visible report per station
    const tags = new Map();
    for (const r of st.reports) if (visibleReport(r)) tags.set(r.station, r);
    const reach = new Set(), onPath = new Set();
    if (pending && pending.path) {
      for (const s of E.WITHIN2[pending.path[0]]) reach.add(s);
      pending.path.forEach((s) => onPath.add(s));
    }
    if (pending && pending.mode === 'copStart') for (let s = 0; s < E.N; s++) reach.add(s);
    if (pending && pending.mode === 'thiefStart') for (let s = 0; s < E.N; s++) if (E.legalThiefStart(st, s)) reach.add(s);
    if (pending && pending.sel != null) onPath.add(pending.sel);
    const transfer = new Set(); { const cnt = new Map(); E.LINES.forEach((L) => L.stations.forEach((s) => cnt.set(s, (cnt.get(s) || 0) + 1))); for (const [s, n] of cnt) if (n > 1) transfer.add(s); }

    for (const S of E.STATIONS) {
      const s = S.id, x = px(s), y = py(s);
      const cls = ['cc-st']; if (transfer.has(s)) cls.push('transfer'); if (reach.has(s)) cls.push('reach'); if (onPath.has(s)) cls.push('path');
      const g = svg('g', { class: cls.join(' '), tabindex: pending ? 0 : null, role: 'button', 'aria-label': 'Station ' + sl(s),
        onclick: () => tapStation(s), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapStation(s); } } });
      g.appendChild(svg('circle', { class: 'hit', cx: x, cy: y, r: 24 }));
      if (heatVals && heatVals[s] > 0.001) g.appendChild(svg('circle', { class: 'heat', cx: x, cy: y, r: 20, style: { opacity: String(Math.min(0.85, 0.15 + Math.sqrt(heatVals[s]) * 1.2)) } }));
      g.appendChild(svg('circle', { class: 'dot', cx: x, cy: y, r: 12 }));
      g.appendChild(svg('text', { class: 'lbl', x, y }, sl(s)));
      root.appendChild(g);
      const r = tags.get(s);
      if (r) {
        const parts = [];
        r.claim.forEach((v, t) => { if (v !== null) parts.push(st.thieves[t].label + v); });
        const rejected = r.acc.some((a) => !a);
        root.appendChild(svg('text', { class: 'cc-tag' + (parts.length ? '' : ' none') + (rejected ? ' bad' : ''), x, y: y + 22 }, parts.length ? parts.join(' ') : '✗'));
      }
      if (seesPieces() && st.pieces.has(s)) root.appendChild(svg('path', { class: 'cc-piece', d: `M${x + 13} ${y - 19} l5 5 l-5 5 l-5 -5 z` }));
    }
    // cops
    const byStation = new Map();
    st.cops.forEach((c) => { if (c.pos >= 0) { if (!byStation.has(c.pos)) byStation.set(c.pos, []); byStation.get(c.pos).push(c); } });
    const OFF = [[-14, -14], [14, -14], [-14, 14], [14, 14], [-20, 0], [20, 0], [0, -20], [0, 20], [0, 0]];
    for (const [s, list] of byStation) list.forEach((c, i) => {
      const [dx, dy] = OFF[i % OFF.length];
      const x = px(s) + dx, y = py(s) + dy;
      const g = svg('g', { class: 'cc-cop' });
      g.appendChild(svg('circle', { cx: x, cy: y, r: 8, fill: TEAM_COLORS[c.team], stroke: '#000', 'stroke-opacity': 0.35 }));
      g.appendChild(svg('text', { x, y }, String(c.num)));
      if (c.human) g.appendChild(svg('circle', { class: 'me', cx: x, cy: y, r: 10.5 }));
      else if (c.exposed || (knowsCrooks() && c.corrupt)) g.appendChild(svg('circle', { class: 'crook', cx: x, cy: y, r: 10.5 }));
      root.appendChild(g);
    });
    // thieves
    for (const th of st.thieves) {
      if (th.pos < 0) continue;
      if (!th.arrested && !seesThieves()) continue;
      const x = px(th.pos) + (th.idx ? 9 : -9), y = py(th.pos) - 24;
      root.appendChild(svg('g', { class: 'cc-thief' + (th.arrested ? ' caught' : '') },
        svg('rect', { x: x - 8, y: y - 8, width: 16, height: 16, rx: 4 }),
        svg('text', { x, y }, th.label)));
    }
    DP.clear(ui.board).appendChild(root);
  }

  function renderPanel() {
    DP.clear(ui.actions);
    if (!pending) { ui.prompt.textContent = ui.idleText || ''; return; }
    const p = pending;
    if (p.mode === 'copStart') {
      ui.prompt.textContent = p.sel == null ? 'Pick your starting station (tap the map).' : 'Start at station ' + sl(p.sel) + '?';
      ui.actions.appendChild(h('button', { class: 'dp-btn primary', disabled: p.sel == null, onclick: confirmPending }, 'Start here'));
    } else if (p.mode === 'thiefStart') {
      ui.prompt.textContent = p.sel == null ? 'Secretly pick a starting hideout (gold-ringed stations are allowed: no loot, no cop).' : 'Hide at station ' + sl(p.sel) + '?';
      ui.actions.appendChild(h('button', { class: 'dp-btn primary', disabled: p.sel == null, onclick: confirmPending }, 'Hide here'));
    } else if (p.mode === 'thief') {
      const vis = E.visitedOf(p.path);
      const loot = vis.filter((v) => st.pieces.has(v)).length;
      ui.prompt.textContent = 'Your move (Thief ' + st.thieves[st.humanThief].label + '). Route: ' + p.path.map(sl).join(' → ') + (p.path.length === 1 ? ' (stay)' : '') + (loot ? ' · grabs ' + loot + ' ◆' : '');
      ui.actions.appendChild(h('button', { class: 'dp-btn primary', onclick: confirmPending }, p.path.length === 1 ? 'Stay here' : 'Move'));
      ui.actions.appendChild(h('button', { class: 'dp-btn', disabled: p.path.length === 1, onclick: () => { p.path = p.path.slice(0, 1); render(); } }, 'Reset'));
    } else if (p.mode === 'cop') {
      const c = me();
      ui.prompt.textContent = 'Your turn (' + teamName(c.team) + ' ' + c.num + '). Route: ' + p.path.map(sl).join(' → ') + (p.path.length === 1 ? ' (stay)' : '') + '. Then act at station ' + sl(p.path[p.path.length - 1]) + '.';
      ui.actions.appendChild(h('button', { class: 'dp-btn primary', onclick: () => finishCop('investigate') }, 'Investigate'));
      ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: () => finishCop('arrest') }, 'Arrest'));
      ui.actions.appendChild(h('button', { class: 'dp-btn', onclick: () => finishCop('pass') }, 'Move only'));
      ui.actions.appendChild(h('button', { class: 'dp-btn', disabled: p.path.length === 1, onclick: () => { p.path = p.path.slice(0, 1); render(); } }, 'Reset'));
    }
  }

  function render() {
    if (!st || !ui) return;
    renderStatus(); renderBoard(); renderPanel(); renderRoster();
    pushViews();
  }
  function idle(text) { ui.idleText = text; renderPanel(); pushViews(); }

  // ------------------------------------------------------------ Human input
  function ask(mode, from) {
    return new Promise((resolve) => {
      pending = { mode, resolve, sel: null, path: from != null ? [from] : null };
      render();
    });
  }
  function tapStation(s) {
    const p = pending; if (!p) return;
    if (p.mode === 'copStart') { p.sel = s; render(); return; }
    if (p.mode === 'thiefStart') { if (E.legalThiefStart(st, s)) { p.sel = s; render(); } else DP.toast('Not allowed: loot or a cop is there.'); return; }
    const path = p.path;
    const at = path.indexOf(s);
    if (at >= 0) { p.path = path.slice(0, at + 1); render(); return; }
    const end = path[path.length - 1];
    if (path.length < 3 && E.NEIGH[end].includes(s)) { p.path = path.concat([s]); render(); return; }
    if (E.DIST[path[0]][s] <= 2) {
      const opts = E.PATHS[path[0]].filter((q) => q[q.length - 1] === s);
      let best = opts[0];
      if (p.mode === 'thief') for (const q of opts) if (E.visitedOf(q).some((v) => st.pieces.has(v))) { best = q; break; }
      if (best) { p.path = best.slice(); render(); return; }
    }
    DP.toast('Too far: you can move at most 2 stops per round.');
  }
  function confirmPending() {
    const p = pending; if (!p) return;
    if (p.mode === 'copStart' || p.mode === 'thiefStart') { if (p.sel == null) return; pending = null; p.resolve(p.sel); render(); return; }
    if (p.mode === 'thief') { pending = null; p.resolve(p.path.slice()); render(); }
  }
  async function finishCop(action) {
    const p = pending; if (!p || p.mode !== 'cop') return;
    if (action === 'arrest' && me().corrupt) {
      const ok = await DP.confirm('Arrest as a crooked cop?', '<p>Arrests by crooked cops are <b>voided publicly</b>. If a thief is here, you will be exposed and everyone will learn where the thief is.</p>');
      if (!ok || pending !== p) return;
    }
    pending = null;
    p.resolve({ path: p.path.slice(), action });
    render();
  }

  // ------------------------------------------------------------ Narration helpers
  function claimText(claim) {
    return claim.map((v, t) => st.thieves[t].label + ': ' + (v === null ? 'no trace' : (v === 0 ? 'started here' : 'last here in round ' + v))).join(', ');
  }
  function reportMessages(res) {
    const r = res.report;
    const out = ['📻 ' + copTag(r.cop) + ' investigated ' + sl(r.station) + ': ' + claimText(r.claim) + '.'];
    for (const cf of res.conflicts) {
      const tl = st.thieves[cf.thief].label;
      if (cf.withCop === null) out.push('⚠ Dispatch: that thief ' + tl + ' info contradicts the record, so it is discarded.');
      else if (cf.rejected === 'new') out.push('⚠ Dispatch: clashes with ' + copTag(cf.withCop) + '\'s earlier thief ' + tl + ' info. The new report is discarded.');
      else out.push('⚠ Dispatch: clashes with ' + copTag(cf.withCop) + '\'s earlier thief ' + tl + ' info. ' + st.cops[cf.withCop].name + '\'s claims are discarded.');
    }
    return out;
  }

  // ------------------------------------------------------------ Narration routing
  // Every log line has an audience (a predicate over seats). Local play has one viewer, so this
  // reproduces the single-player messages; LAN play sends each remote seat only its own lines.
  function say(aud, msg, cls, toast) {
    for (const s of viewers()) {
      if (!aud(s)) continue;
      if (remoteSeat(s)) room.push(seatPlayer[s], 'log', { m: msg, cls: cls || null, toast: toast || null });
      else { log(msg, cls); if (toast) DP.toast(toast); }
    }
  }
  function introFor(s) {
    if (s < 2) {
      const mine = st.thieves[s], mate = st.thieves[1 - s];
      return ['You are Thief ' + mine.label + '. Your partner is ' + mate.name + ' (Thief ' + mate.label + ').',
        '🎭 Crooked cops on your side: ' + st.cops.filter((c) => c.corrupt).map((c) => copTag(c.idx)).join(' and ') + '.',
        'Goal: ' + CFG.TARGET + ' pieces between you within ' + CFG.ROUNDS + ' rounds. ◆ marks the loot.'];
    }
    const c = st.cops[s - 2];
    if (c.corrupt) {
      const partner = st.cops.find((x) => x.corrupt && x.idx !== c.idx);
      return ['You are a CROOKED cop on the ' + teamName(c.team) + ' team. Your partner: ' + copTag(partner.idx) + '.',
        'You see the thieves every round. Help them reach ' + CFG.TARGET + ' pieces by misleading your fellow cops, and don\'t get voted out.'];
    }
    return ['You are an honest cop: ' + teamName(c.team) + ' ' + c.num + '. Two of the nine cops are crooked, and one of them might be on your team.',
      'Investigate stations to find trails, then arrest a thief by stopping on their station.'];
  }

  /**
   * One decision for a seat: this device's player (localFn), a remote player's device (bot takes over
   * if they drop or send something illegal), or the bot after a short delay.
   */
  async function decide(seat, kind, localFn, botFn, ok, botDelay, extra) {
    if (remoteSeat(seat)) {
      const a = await room.ask(seatPlayer[seat], kind, viewFor(seat, extra), { fallback: botFn });
      return ok(a) ? a : botFn();
    }
    if (seatHuman(seat)) return localFn();
    if (botDelay) await wait(botDelay);
    return botFn();
  }

  // ------------------------------------------------------------ Main flow
  function resetRun() {
    flushedRound = 0; radio = {}; pending = null; revealAll = false;
  }
  async function play(r) {
    const my = ++gen;
    resetRun();
    st = E.newGame({ role: r, names: DP.botNames(10) });
    st.round = 0;
    buildUI();
    render();
    return runGame(my);
  }

  function newNetGame() {
    const my = ++gen;
    room.cancelAsks();
    resetRun();
    st = E.newGame({ role: 'cop', names: DP.botNames(10) });
    st.cops.forEach((c) => { c.human = false; });
    st.thieves.forEach((t) => { t.human = false; });
    st.humanCop = -1; st.humanThief = -1;
    // Humans get random seats (thief, honest cop or crooked cop); everyone else is a bot.
    const bots = DP.botNames(11);
    const seats = DP.shuffle(Array.from({ length: 11 }, (_, i) => i));
    seatPlayer = {};
    const setName = (s, n) => { if (s < 2) st.thieves[s].name = n; else st.cops[s - 2].name = n; };
    for (let s = 0; s < 11; s++) setName(s, bots[s]);
    room.players.forEach((p, i) => { seatPlayer[seats[i]] = p.id; setName(seats[i], p.name); });
    const hs = seats[0];
    if (hs < 2) { st.thieves[hs].human = true; st.humanThief = hs; } else { st.cops[hs - 2].human = true; st.humanCop = hs - 2; }
    st.round = 0;
    buildUI();
    room.push('*', 'result', null);
    room.push('*', 'newgame', true);
    render();
    return runGame(my);
  }

  async function runGame(my) {
    const alive = () => my === gen;
    const S = st; // bot fallbacks may run late; they must use this game's state
    for (const s of viewers()) introFor(s).forEach((line) => say((x) => x === s, line));
    idle('Cops are choosing starting stations…');
    // Cop placement (team order)
    for (const c of st.cops) {
      if (!alive()) return;
      if (!seatHuman(2 + c.idx)) idle('Cops are choosing starting stations…');
      else if (remoteSeat(2 + c.idx)) idle(copTag(c.idx) + ' is choosing a starting station…');
      const s = await decide(2 + c.idx, 'copStart', () => ask('copStart'), () => E.copStartChoice(S, c.idx),
        (v) => Number.isInteger(v) && v >= 0 && v < E.N, 120);
      if (!alive()) return;
      E.placeCop(st, c.idx, s);
      render();
    }
    say(ALL, 'All cops are in position.');
    idle('The thieves are choosing secret hideouts…');
    for (const th of st.thieves) {
      if (!alive()) return;
      const s = await decide(th.idx, 'thiefStart', () => ask('thiefStart'), () => E.thiefStartChoice(S, th.idx),
        (v) => Number.isInteger(v) && E.legalThiefStart(S, v), 200);
      if (!alive()) return;
      E.placeThief(st, th.idx, s);
      say(seerSeat, thiefTag(th.idx) + ' hides at station ' + sl(s) + '.');
    }
    say((x) => !seerSeat(x), 'The thieves have vanished into the network.');
    render();

    while (!st.over) {
      if (!alive()) return;
      E.startRound(st);
      say(ALL, '— Round ' + st.round + ' —', 'round');
      render();
      // Thieves
      const paths = [null, null];
      const claimed = [];
      for (const th of st.thieves) {
        if (th.arrested) continue;
        if (remoteSeat(th.idx)) idle('The thieves are moving…');
        paths[th.idx] = await decide(th.idx, 'thief', () => ask('thief', th.pos), () => E.thiefPathChoice(S, th.idx, claimed),
          (v) => E.isLegalPath(v) && v[0] === th.pos, 0);
        if (!alive()) return;
        E.visitedOf(paths[th.idx]).forEach((v) => claimed.push(v));
      }
      if (!seesThieves()) { idle('The thieves are moving…'); await wait(500); if (!alive()) return; }
      const before = st.thieves.map((t) => t.pos);
      const ev = E.applyThiefMoves(st, paths);
      for (const e of ev) {
        const p = paths[e.thief];
        say(seerSeat, thiefTag(e.thief) + (p.length === 1 ? ' stays at ' + sl(before[e.thief]) : ' moves ' + p.map(sl).join(' → ')) + (e.collected ? ' and grabs ' + e.collected + ' ◆' : '') + '.');
      }
      say((x) => !seerSeat(x), 'The thieves have moved.');
      render();
      if (st.over) break;
      // Cops
      for (const c of st.queue) {
        if (!alive()) return;
        const cop = st.cops[c];
        const seat = 2 + c;
        if (!seatHuman(seat) || remoteSeat(seat)) idle(copTag(c) + ' is acting…');
        const dec = await decide(seat, 'cop', () => ask('cop', cop.pos), () => E.copBotTurn(S, c),
          (v) => v && E.isLegalPath(v.path) && v.path[0] === cop.pos && ['investigate', 'arrest', 'pass'].includes(v.action), 380);
        if (!alive()) return;
        const from = cop.pos;
        E.applyCopMove(st, c, dec.path);
        const moveTxt = dec.path.length === 1 ? 'stays at ' + sl(from) : 'moves to ' + sl(cop.pos);
        if (dec.action === 'arrest') {
          const rec = E.arrest(st, c);
          if (rec.voided) {
            say(ALL, '🚨 ' + copTag(c) + ' ' + moveTxt + ' and arrests ' + rec.thieves.map((t) => thiefTag(t)).join(' & ') + ', but the arrest is VOIDED. ' + cop.name + ' is exposed as crooked!', null, cop.name + ' exposed as crooked!');
          } else if (rec.thieves.length) {
            say(ALL, '🚨 ' + copTag(c) + ' ' + moveTxt + ' and ARRESTS ' + rec.thieves.map((t) => thiefTag(t)).join(' & ') + '! ' + rec.lost + ' piece(s) lost.', null, teamName(cop.team) + ' team caught a thief!');
          } else {
            say(ALL, '🚫 ' + copTag(c) + ' ' + moveTxt + ' and attempts an arrest. Nobody there.');
          }
          for (const d of rec.dropped || []) say(ALL, '⚠ Dispatch: ' + copTag(d.cop) + '\'s claim about thief ' + st.thieves[d.thief].label + ' no longer fits the facts and is discarded.');
        } else if (dec.action === 'investigate') {
          const truth = E.investigate(st, c);
          let claim;
          if (!seatHuman(seat)) claim = E.botReport(st, c, truth);
          else if (cop.corrupt) {
            claim = await decide(seat, 'report', () => corruptReport(truth), () => E.botReport(S, c, truth),
              (v) => Array.isArray(v) && v.length === truth.length && v.every((x) => x === null || (Number.isInteger(x) && x >= 0 && x <= S.round)), 0, { truth });
          } else claim = truth.slice();
          if (!alive()) return;
          const res = E.submitReport(st, c, claim, truth);
          if (seatHuman(seat) && !cop.corrupt) say((x) => x === seat, '🔍 You find: ' + claimText(truth) + '.');
          const msgs = reportMessages(res);
          const nowFor = (x) => x < 2 || st.cops[x - 2].team === cop.team;
          msgs.forEach((m) => say(nowFor, m));
          say((x) => !nowFor(x), '🔍 ' + copTag(c) + ' ' + moveTxt + ' and investigates (report comes over the radio at the end of the round).');
          for (const x of viewers()) if (!nowFor(x)) (radio[x] = radio[x] || []).push(...msgs);
        } else {
          say(ALL, '🚶 ' + copTag(c) + ' ' + moveTxt + '.');
        }
        render();
        if (st.over) break;
      }
      if (!alive()) return;
      flushRadio();
      if (st.over) break;
      const er = E.endRound(st);
      if (er.reveal !== null) say(ALL, '📢 Loot check: the thieves hold ' + er.reveal + ' piece(s) in total.');
      render();
    }
    flushRadio();
    say(ALL, '🏁 ' + st.endReason);
    render();
    await wait(600);
    if (!alive()) return;
    await votePhase(alive);
  }

  function flushRadio() {
    flushedRound = st.round;
    for (const x of Object.keys(radio).map(Number)) {
      const msgs = radio[x];
      if (msgs && msgs.length) { say((y) => y === x, '📻 Radio round-up:'); msgs.forEach((m) => say((y) => y === x, m)); }
    }
    radio = {};
    render();
  }

  async function corruptReport(truth) {
    const opts = [{ label: 'Report the truth', value: truth.slice(), primary: true }];
    const nothing = truth.map((v, t) => (st.thieves[t].arrested ? v : null));
    if (nothing.some((v, i) => v !== truth[i])) opts.push({ label: 'Claim: no trace', value: nothing });
    for (const th of st.thieves) {
      if (th.arrested || truth[th.idx] === st.round) continue;
      const lie = truth.slice(); lie[th.idx] = st.round;
      opts.push({ label: 'Claim: ' + th.label + ' passed this round', value: lie });
    }
    const where = st.thieves.filter((t) => !t.arrested).map((t) => t.label + ' at ' + sl(t.pos)).join(', ');
    const v = await DP.modal({
      title: 'Your report',
      html: '<p>The truth at station ' + sl(me().pos) + ': <b>' + DP.esc(claimText(truth)) + '</b>.</p><p class="dp-muted dp-small">Thieves right now: ' + DP.esc(where) + '. A lie that contradicts other reports gets flagged by dispatch and makes you look suspicious.</p>',
      dismissable: false,
      buttons: opts,
    });
    return v || truth.slice();
  }


  /** The team vote dialog for the cop on this screen. Resolves with a teammate's index or null. */
  async function voteModal() {
    const mates = E.teammates(st, me().idx);
    const flags = (c) => st.reports.filter((r) => r.cop === c.idx && r.acc.some((a) => !a)).length;
    const html = '<p>Your team votes on who is crooked. A majority (2 of 3) is needed.</p><ul>' +
      mates.map((c) => '<li>' + DP.esc(copTag(c.idx)) + ': ' + flags(c) + ' discarded report(s)' + (c.exposed ? ', <b>exposed</b>' : '') + '</li>').join('') + '</ul>' +
      (me().corrupt ? '<p class="dp-small dp-muted">You are crooked: framing an honest teammate is allowed.</p>' : '');
    const v = await DP.modal({ title: 'Team vote', html, dismissable: false,
      buttons: mates.map((c) => ({ label: 'Vote ' + c.name, value: c.idx })).concat([{ label: 'None', value: 'none', primary: true }]) });
    return (v === 'none' || v === null) ? null : v;
  }

  async function votePhase(alive) {
    const S = st;
    const votes = st.cops.map((c) => (seatHuman(2 + c.idx) ? null : E.botVote(st, c.idx)));
    // Every human cop votes at the same time, in secret.
    const humanCops = st.cops.filter((c) => seatHuman(2 + c.idx));
    if (humanCops.some((c) => remoteSeat(2 + c.idx))) idle('Teams are voting…');
    const got = await Promise.all(humanCops.map((c) => decide(2 + c.idx, 'vote', voteModal, () => E.botVote(S, c.idx),
      (v) => v === null || E.teammates(S, c.idx).some((m) => m.idx === v), 0)));
    if (!alive()) return;
    humanCops.forEach((c, i) => { votes[c.idx] = got[i]; });
    const res = E.resolveVotes(st, votes);
    for (const t of res.teams) {
      const who = t.target === null ? 'nobody' : copTag(t.target) + (st.cops[t.target].corrupt ? ' (crooked!)' : ' (honest!)');
      say(ALL, '🗳 ' + teamName(t.team) + ' team votes out ' + who + '.');
    }
    render();
    await wait(400);
    if (!alive()) return;
    const rows = [];
    st.thieves.forEach((t) => rows.push([thiefTag(t.idx) + ' ' + (t.human && !net ? '' : t.name), res.pay.thieves[t.idx]]));
    st.cops.forEach((c) => rows.push([copTag(c.idx) + (c.corrupt ? ' 🎭' : '') + (res.votedOut.includes(c.idx) ? ' (voted out)' : ''), res.pay.cops[c.idx]]));
    const lies = st.cops.filter((c) => c.corrupt).map((c) => DP.esc(c.name) + ': ' + st.reports.filter((r) => r.cop === c.idx && r.lie).length + ' lie(s)').join(', ');
    const loot = E.piecesHeld(st);
    const html = '<div class="cc-result"><p><b>' + (st.winner === 'thieves' ? 'The thieves got away with it.' : 'The police win.') + '</b> ' + DP.esc(st.endReason) + ' (round ' + st.endRound + ', loot held: ' + loot + '/' + CFG.TARGET + ')</p>' +
      '<p>Crooked cops: ' + st.cops.filter((c) => c.corrupt).map((c) => DP.esc(copTag(c.idx))).join(' and ') + '. ' + lies + '.</p>' +
      '<table>' + rows.map(([a, b]) => '<tr><td>' + DP.esc(a) + '</td><td>' + b + ' ◆</td></tr>').join('') + '</table></div>';
    renderRevealBoard();
    if (!net) {
      const win = E.humanWon(st);
      DP.showResult({ win, title: win ? 'You win!' : 'You lose', html, onAgain: start });
      return;
    }
    for (const s of viewers()) {
      const win = winFor(s);
      const mine = '<p class="dp-small dp-muted">You were ' + DP.esc(seatName(s)) + '.</p>';
      if (remoteSeat(s)) room.push(seatPlayer[s], 'result', { win, html: mine + html });
      else showNetResult({ win, html: mine + html });
    }
  }

  function winFor(s) {
    if (s < 2) return st.winner === 'thieves';
    const c = st.cops[s - 2];
    const out = (st.votedOut || []).includes(c.idx);
    return (c.corrupt ? st.winner === 'thieves' : st.winner === 'cops') && !out;
  }
  function seatName(s) {
    if (s < 2) return 'Thief ' + st.thieves[s].label;
    const c = st.cops[s - 2];
    return teamName(c.team) + ' ' + c.num + (c.corrupt ? ' (crooked cop)' : ' (honest cop)');
  }
  function showNetResult(r) {
    DP.showResult({ win: r.win, title: r.win ? 'You win!' : 'You lose', html: r.html, onAgain: netAgain });
  }
  function netAgain() {
    if (isHost()) newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  function renderRevealBoard() {
    // After the game everything is revealed: show thieves and loot.
    revealAll = true;
    renderBoard(); renderRoster();
    idle('Game over. Thieves, loot, and crooked cops are now revealed on the map.');
  }

  // ------------------------------------------------------------ LAN: views
  function pushViews() {
    if (!isHost() || !st) return;
    for (const s of Object.keys(seatPlayer).map(Number)) if (remoteSeat(s)) room.push(seatPlayer[s], 'view', viewFor(s));
  }

  /**
   * Everything seat s may see, as plain JSON. Hidden: RNG, thief trails and visit history, report
   * truths and lie flags, suspicion scores, loot (thieves only), thief positions and haul (thieves and
   * crooked cops only), who is crooked (thieves and crooked cops only, or once exposed), and other
   * teams' reports until the end-of-round radio round-up.
   */
  function viewFor(s, extra) {
    const isT = s < 2, myCop = isT ? -1 : s - 2;
    const sees = revealAll || isT || st.cops[myCop].corrupt;
    const visRep = (r) => revealAll || isT || r.round <= flushedRound || st.cops[r.cop].team === st.cops[myCop].team;
    const v = {
      cfg: st.cfg, round: st.round, phase: st.phase, over: st.over, winner: st.over ? st.winner : null,
      endRound: st.endRound, endReason: st.over ? st.endReason : '',
      humanCop: myCop, humanThief: isT ? s : -1,
      cops: st.cops.map((c) => ({ idx: c.idx, team: c.team, num: c.num, name: c.name, pos: c.pos, exposed: c.exposed,
        human: c.idx === myCop, corrupt: sees || c.exposed ? c.corrupt : false })),
      thieves: st.thieves.map((t) => ({ idx: t.idx, label: t.label, name: t.name, arrested: t.arrested, arrestRound: t.arrestRound,
        lostPieces: t.lostPieces || 0, human: t.idx === s, pos: sees || t.arrested ? t.pos : -1, carried: sees ? t.carried : 0 })),
      pieces: revealAll || isT ? Array.from(st.pieces) : [],
      reports: st.reports.filter(visRep).map((r) => Object.assign({ id: r.id, round: r.round, cop: r.cop, station: r.station, claim: r.claim.slice(), acc: r.acc.slice() }, revealAll ? { lie: !!r.lie } : {})),
      facts: st.facts, arrests: st.arrests.map((a) => ({ round: a.round, cop: a.cop, station: a.station, thieves: a.thieves.slice(), voided: a.voided, lost: a.lost })),
      reveals: st.reveals, votedOut: st.votedOut || null, pay: st.pay || null,
    };
    return JSON.parse(JSON.stringify(Object.assign({ st: v, me: s, flushedRound, revealAll, idle: (ui && ui.idleText) || '' }, extra || {})));
  }

  // ------------------------------------------------------------ LAN: client
  function netClient() {
    net = true;
    const waiting = () => { st = null; buildUI(); ui.prompt.textContent = 'Connected. Waiting for ' + room.hostName + ' to start…'; };
    waiting();
    const apply = (v) => {
      const x = v.st;
      x.pieces = new Set(x.pieces);
      x.rng = Math.random; x.modelCache = null;
      x.suspicion = x.cops.map(() => 0);
      st = x;
      flushedRound = v.flushedRound; revealAll = v.revealAll;
      ui.idleText = v.idle;
    };
    const closeModals = () => document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
    room.on('newgame', () => { closeModals(); pending = null; waiting(); });
    room.on('view', (v) => { apply(v); render(); });
    room.on('log', (l) => { if (!l) return; log(l.m, l.cls); if (l.toast) DP.toast(l.toast); });
    room.on('result', (r) => { if (r) { pending = null; if (st) render(); showNetResult(r); } });
    room.on('cancel', () => { pending = null; closeModals(); if (st) render(); });
    const onAsk = (kind, fn) => room.onAsk(kind, (v) => { apply(v); return fn(v); });
    onAsk('copStart', () => ask('copStart'));
    onAsk('thiefStart', () => ask('thiefStart'));
    onAsk('thief', () => ask('thief', st.thieves[st.humanThief].pos));
    onAsk('cop', () => ask('cop', me().pos));
    onAsk('report', (v) => { render(); return corruptReport(v.truth); });
    onAsk('vote', () => { render(); return voteModal(); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's2-crooked-cops', min: 2, max: 8 });
    if (!r) return start();
    room = r; net = true;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
