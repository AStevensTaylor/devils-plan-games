(function () {
  'use strict';
  const { h } = DP;
  const E = window.MontageEngine;

  const RULES = `
<p><strong>Goal:</strong> as a team, spot every repeated portrait in a fast slideshow. Each time someone catches the repeat, that player earns a <strong>Piece</strong>. You want the team to succeed <em>and</em> you want the Pieces for yourself.</p>
<h3>Setup</h3>
<ul>
  <li>4 players: You and 3 bots. Everyone watches the same screen.</li>
  <li>The portraits are composite sketches ("montages") built from hair, face shape, eyes, brows, nose, mouth, accessories and shirt colour.</li>
  <li>The match has <strong>5 rounds</strong>. The team shares a limit of <strong>10 wrong buzzes</strong> for the whole match.</li>
</ul>
<h3>How a round works</h3>
<ul>
  <li>Portraits appear one at a time, each for <strong>3 seconds</strong> (2.2 s on Hard).</li>
  <li>Somewhere in the round, a portrait you have already seen <strong>this round</strong> appears again, exactly identical. Buzz while it is on screen.</li>
  <li>Watch out for <strong>look-alikes</strong>: faces that differ from an earlier one by only one or two details (a different nose, brows, glasses...). They are <em>not</em> repeats.</li>
  <li>Tap <strong>BUZZ</strong> (or press <kbd>Space</kbd> / <kbd>Enter</kbd>). Each player can buzz once per portrait.</li>
</ul>
<h3>Scoring</h3>
<ul>
  <li><strong>Correct buzz:</strong> the first player to buzz on the repeat gains 1 Piece, and the round ends.</li>
  <li><strong>Wrong buzz:</strong> buzzing on a portrait that is not a repeat adds 1 team strike.</li>
</ul>
<h3>End of the match</h3>
<ul>
  <li><strong>Failure:</strong> the team reaches 10 wrong buzzes, <em>or</em> a repeat leaves the screen with nobody buzzing (instant failure).</li>
  <li><strong>Success:</strong> all 5 repeats are caught.</li>
  <li><strong>You win</strong> if the team succeeds and you hold at least as many Pieces as every bot (and at least 1).</li>
</ul>
<h3>House rules</h3>
<p>The show only states the core rules (3-second slides, buzz on the repeat, the buzzer earns a Piece, 10 wrong buzzes or a missed repeat means failure). The following were added for this version:</p>
<ul>
  <li>Exactly one repeat per round; the round ends when it is caught. Each round starts with a fresh set of faces, so only faces from the current round count.</li>
  <li>5 rounds, 4 players, and look-alike faces to make it harder.</li>
  <li>Bots have imperfect memory and occasionally buzz on look-alikes. They get more careful as strikes pile up. If you leave everything to them, they will sometimes all miss.</li>
  <li>The personal win condition (most Pieces) and the Hard mode are house additions.</li>
</ul>
<h3>Playing on several devices</h3>
<ul>
  <li>Choose <strong>Host game</strong> and share the room code. Up to 4 people each watch the slideshow on their own device and buzz from it. Empty seats are filled by bots, and a player who drops out is covered by a bot until they reconnect.</li>
  <li>The host picks the difficulty. Your seat is marked <strong>(you)</strong>. You win if the team succeeds and nobody holds more Pieces than you (and you have at least 1).</li>
</ul>`;

  const app = DP.mount({ id: 's1-montage', rules: RULES });

  // ---------- Face rendering (inline SVG) ----------
  const SKIN = ['#f6d7bd', '#e8b98f', '#c98e62', '#9a6440', '#6b4128'];
  const HAIRC = ['#1d1a1a', '#5a3a22', '#d9b25a', '#b5482a', '#9a9aa2'];
  const SHIRT = ['#3a6fd8', '#d84a4a', '#3fa36b', '#8a5ad8', '#e39a2b'];
  const SHAPES = [[24, 29], [21, 32], [28, 26]];
  const NS = 'http://www.w3.org/2000/svg';

  function faceSVG(f, size) {
    const [rx, ry] = SHAPES[f.shape];
    const cx = 50, cy = 50, top = cy - ry;
    const skin = SKIN[f.skin], hair = HAIRC[f.hairColor], ink = '#2a1d1a';
    const p = [];
    p.push(`<rect width="100" height="100" fill="#cdd5e1"/>`);
    // long hair behind head
    if (f.hair === 2) p.push(`<path d="M${cx - rx - 4} ${cy - 4} Q${cx - rx - 6} ${top - 4} ${cx} ${top - 4} Q${cx + rx + 6} ${top - 4} ${cx + rx + 4} ${cy - 4} L${cx + rx + 6} ${cy + 30} L${cx - rx - 6} ${cy + 30} Z" fill="${hair}"/>`);
    // neck + shirt
    p.push(`<rect x="43" y="${cy + ry - 8}" width="14" height="16" fill="${skin}"/>`);
    p.push(`<path d="M6 100 Q10 ${cy + ry + 6} 50 ${cy + ry + 4} Q90 ${cy + ry + 6} 94 100 Z" fill="${SHIRT[f.shirt]}"/>`);
    // ears + head
    p.push(`<circle cx="${cx - rx}" cy="${cy + 2}" r="4.5" fill="${skin}"/><circle cx="${cx + rx}" cy="${cy + 2}" r="4.5" fill="${skin}"/>`);
    p.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${skin}"/>`);
    // beard (under mouth)
    if (f.extra === 3) p.push(`<path d="M${cx - rx + 2} ${cy + 4} Q${cx - rx + 4} ${cy + ry + 4} ${cx} ${cy + ry + 3} Q${cx + rx - 4} ${cy + ry + 4} ${cx + rx - 2} ${cy + 4} Q${cx} ${cy + 22} ${cx - rx + 2} ${cy + 4} Z" fill="${hair}"/>`);
    // hair on top
    const cap = `M${cx - rx - 1} ${cy - 2} Q${cx - rx - 2} ${top - 3} ${cx} ${top - 3} Q${cx + rx + 2} ${top - 3} ${cx + rx + 1} ${cy - 2} Q${cx + rx - 4} ${top + 10} ${cx} ${top + 9} Q${cx - rx + 4} ${top + 10} ${cx - rx - 1} ${cy - 2} Z`;
    if (f.hair === 1 || f.hair === 2 || f.hair === 3) p.push(`<path d="${cap}" fill="${hair}"/>`);
    if (f.hair === 3) p.push(`<circle cx="${cx}" cy="${top - 6}" r="8" fill="${hair}"/>`);
    if (f.hair === 4) {
      let d = `M${cx - rx} ${cy - 6}`;
      const n = 6;
      for (let i = 0; i <= n; i++) {
        const x = cx - rx + (2 * rx * i) / n;
        d += ` L${x} ${top + 8} L${x + rx / n} ${top - 8}`;
      }
      d += ` L${cx + rx} ${cy - 6} Q${cx} ${top + 12} ${cx - rx} ${cy - 6} Z`;
      p.push(`<path d="${d}" fill="${hair}"/>`);
    }
    if (f.hair === 5) {
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (1 - i / 6);
        p.push(`<circle cx="${(cx + Math.cos(a) * (rx - 1)).toFixed(1)}" cy="${(cy - 4 - Math.sin(a) * (ry - 2)).toFixed(1)}" r="7" fill="${hair}"/>`);
      }
    }
    // brows (hair colour)
    const by = cy - 9;
    const brow = (s) => {
      if (f.brows === 0) return `M${cx + s * 5} ${by} L${cx + s * 15} ${by}`;
      if (f.brows === 1) return `M${cx + s * 5} ${by + 1} Q${cx + s * 10} ${by - 5} ${cx + s * 15} ${by + 1}`;
      return `M${cx + s * 5} ${by + 2} L${cx + s * 15} ${by - 3}`;
    };
    p.push(`<path d="${brow(-1)} ${brow(1)}" stroke="${hair}" stroke-width="2.8" stroke-linecap="round" fill="none"/>`);
    // eyes
    const ey = cy - 2;
    for (const s of [-1, 1]) {
      const ex = cx + s * 10;
      if (f.eyes === 0) p.push(`<circle cx="${ex}" cy="${ey}" r="2.6" fill="${ink}"/>`);
      else if (f.eyes === 1) p.push(`<circle cx="${ex}" cy="${ey}" r="4.6" fill="#fff" stroke="${ink}" stroke-width=".8"/><circle cx="${ex}" cy="${ey + .5}" r="2.2" fill="${ink}"/>`);
      else if (f.eyes === 2) p.push(`<path d="M${ex - 4} ${ey} Q${ex} ${ey + 3.5} ${ex + 4} ${ey}" stroke="${ink}" stroke-width="2" fill="none" stroke-linecap="round"/>`);
      else p.push(`<ellipse cx="${ex}" cy="${ey}" rx="4" ry="2" fill="${ink}"/>`);
    }
    // glasses
    if (f.extra === 1) p.push(`<g stroke="#222" stroke-width="1.6" fill="none"><circle cx="${cx - 10}" cy="${ey}" r="7"/><circle cx="${cx + 10}" cy="${ey}" r="7"/><path d="M${cx - 3} ${ey} L${cx + 3} ${ey}"/></g>`);
    // nose
    const ny = cy + 8, shade = 'rgba(80,40,20,.55)';
    if (f.nose === 0) p.push(`<path d="M${cx} ${ny - 6} L${cx} ${ny + 2}" stroke="${shade}" stroke-width="2" stroke-linecap="round"/>`);
    else if (f.nose === 1) p.push(`<circle cx="${cx}" cy="${ny}" r="3.6" fill="${shade}"/>`);
    else p.push(`<path d="M${cx + 1} ${ny - 7} L${cx - 4} ${ny + 2} L${cx + 3} ${ny + 2}" stroke="${shade}" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`);
    // mustache
    if (f.extra === 2) p.push(`<path d="M${cx - 9} ${ny + 8} Q${cx - 4} ${ny + 3} ${cx} ${ny + 6} Q${cx + 4} ${ny + 3} ${cx + 9} ${ny + 8} Q${cx} ${ny + 7} ${cx - 9} ${ny + 8} Z" fill="${hair}"/>`);
    // mouth
    const my = cy + 17;
    if (f.mouth === 0) p.push(`<path d="M${cx - 7} ${my - 1} Q${cx} ${my + 6} ${cx + 7} ${my - 1}" stroke="#7a2630" stroke-width="2.2" fill="none" stroke-linecap="round"/>`);
    else if (f.mouth === 1) p.push(`<path d="M${cx - 6} ${my + 1} L${cx + 6} ${my + 1}" stroke="#7a2630" stroke-width="2.2" stroke-linecap="round"/>`);
    else if (f.mouth === 2) p.push(`<ellipse cx="${cx}" cy="${my + 1}" rx="4.5" ry="3.5" fill="#7a2630"/>`);
    else p.push(`<path d="M${cx - 6} ${my + 1} Q${cx + 2} ${my + 2} ${cx + 7} ${my - 3}" stroke="#7a2630" stroke-width="2.2" fill="none" stroke-linecap="round"/>`);
    // earrings / blush
    if (f.extra === 4) p.push(`<circle cx="${cx - rx}" cy="${cy + 9}" r="2.6" fill="#e8b64a"/><circle cx="${cx + rx}" cy="${cy + 9}" r="2.6" fill="#e8b64a"/>`);
    if (f.extra === 5) p.push(`<circle cx="${cx - 13}" cy="${cy + 9}" r="4" fill="rgba(235,90,110,.45)"/><circle cx="${cx + 13}" cy="${cy + 9}" r="4" fill="rgba(235,90,110,.45)"/>`);

    const wrap = document.createElement('div');
    wrap.className = 'mt-face';
    if (size) { wrap.style.width = size + 'px'; wrap.style.height = size + 'px'; }
    wrap.innerHTML = `<svg xmlns="${NS}" viewBox="0 0 100 100" role="img" aria-label="Portrait">${p.join('')}</svg>`;
    return wrap;
  }


  // ---------- Global keyboard (attached once) ----------
  let onBuzzKey = null;
  document.addEventListener('keydown', (e) => {
    if (!onBuzzKey || e.repeat) return;
    if (document.querySelector('.dp-modal-backdrop')) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onBuzzKey(); }
  });

  let runId = 0;

  // ---------- Network play state ----------
  const SEATS = 4;
  let room = null;       // DPNet room (null = local play)
  let seatIds = [];      // host: DPNet player id per seat, null = bot
  let netBuzz = null;    // host: (seat, slideId) => void, set while a match runs
  let netGame = null;    // host: running engine state (for disconnect → bot takeover)
  let netLog = null;
  let lastDiff = 'normal';
  const isNet = () => !!room;
  const remote = (i) => isNet() && room.role === 'host' && !!seatIds[i] && seatIds[i] !== 'host';

  // ---------- Shared match screen (used by local play, the LAN host and LAN clients) ----------
  const COLORS = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)'];

  function compareNode(o, d, fo, fd) {
    return h('div', { class: 'mt-compare' },
      h('div', null, faceSVG(fo, 96), h('div', { class: 'dp-small dp-muted' }, 'Portrait #' + (o + 1))),
      h('div', { class: 'mt-eq' }, '='),
      h('div', null, faceSVG(fd, 96), h('div', { class: 'dp-small dp-muted' }, 'Portrait #' + (d + 1))));
  }

  /** Builds the match layout. `meSeat` is the seat shown on this screen (labelled "(you)" in LAN play). */
  function buildUI(names, meSeat) {
    DP.clear(app.main);
    const pills = {
      round: h('span', { class: 'dp-pill accent' }),
      slide: h('span', { class: 'dp-pill' }),
      strikes: h('span', { class: 'dp-pill bad' }),
    };
    const status = h('div', { class: 'dp-status' }, pills.round, pills.slide, pills.strikes);
    const chips = names.map((n, i) => h('div', { class: 'mt-chip' + (isNet() && i === meSeat ? ' mt-me' : ''), style: { borderColor: COLORS[i] } },
      h('span', { class: 'mt-dot', style: { background: COLORS[i] } }), h('span', { class: 'mt-name' }, n + (isNet() && i === meSeat ? ' (you)' : '')), h('span', { class: 'mt-pc' }, '0')));
    const playersRow = h('div', { class: 'mt-players' }, chips);
    const frame = h('div', { class: 'mt-frame' });
    const banner = h('div', { class: 'mt-banner' });
    const bar = h('div', { class: 'mt-bar' });
    const stage = h('div', { class: 'mt-stage' }, frame, banner, h('div', { class: 'mt-track' }, bar));
    const buzzBtn = h('button', { class: 'dp-btn primary block mt-buzz', disabled: true }, 'BUZZ');
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, status, playersRow, stage, buzzBtn, logWrap));
    const log = DP.log(logWrap);
    const ui = {
      chips, frame, bar, buzzBtn, log,
      status(round, rounds, pos, strikes, maxStrikes, pieces) {
        pills.round.textContent = 'Round ' + Math.min(rounds, round + 1) + '/' + rounds;
        pills.slide.textContent = 'Portrait #' + Math.max(0, pos + 1);
        pills.strikes.textContent = '✗ ' + strikes + '/' + maxStrikes;
        pieces.forEach((pc, i) => { if (chips[i]) chips[i].querySelector('.mt-pc').textContent = '🧩 ' + pc; });
      },
      setBanner(text, kind) { banner.textContent = text || ''; banner.className = 'mt-banner' + (kind ? ' ' + kind : '') + (text ? ' show' : ''); },
      flashChip(i, kind) { const c = chips[i]; if (!c) return; c.classList.remove('good', 'bad'); void c.offsetWidth; c.classList.add(kind); setTimeout(() => c.classList.remove(kind), 900); },
      frameFx(kind) {
        if (kind === 'good') frame.classList.add('good');
        else if (kind === 'bad') { frame.classList.remove('bad'); void frame.offsetWidth; frame.classList.add('bad'); }
        else frame.classList.remove('good', 'bad');
      },
      /** scene: null | {t:'intro', round} | {t:'slide', face} | {t:'compare', o, d, fo, fd} */
      setScene(sc) {
        DP.clear(frame);
        if (!sc) return;
        if (sc.t === 'intro') frame.appendChild(h('div', { class: 'mt-intro' }, h('div', { class: 'mt-intro-big' }, 'Round ' + (sc.round + 1)), h('div', { class: 'dp-muted' }, 'New faces. Watch for the one that returns.')));
        else if (sc.t === 'slide') frame.appendChild(faceSVG(sc.face));
        else if (sc.t === 'compare') frame.appendChild(compareNode(sc.o, sc.d, sc.fo, sc.fd));
      },
      barStart(ms) { bar.style.transition = 'none'; bar.style.width = '100%'; void bar.offsetWidth; bar.style.transition = 'width ' + ms + 'ms linear'; bar.style.width = '0%'; },
      barFreeze() { const w = getComputedStyle(bar).width; bar.style.transition = 'none'; bar.style.width = w; },
      barZero() { bar.style.transition = 'none'; bar.style.width = '0%'; },
    };
    return ui;
  }

  /** Banner text for a buzz/miss event, worded for the viewer's seat. */
  function bannerText(b, names, viewer) {
    if (!b) return '';
    const who = b.p === viewer ? 'You' : names[b.p];
    if (b.k === 'correct') return who + ' caught the repeat! +1 Piece';
    if (b.k === 'wrong') return who + ': wrong, that face is new (✗ ' + b.strikes + ')';
    if (b.k === 'missed') return 'Nobody buzzed! That was a repeat.';
    return '';
  }

  function start() {
    runId++;
    onBuzzKey = null;
    netBuzz = null; netGame = null;
    DP.clear(app.main);
    let diff = isNet() ? lastDiff : 'normal';
    const btns = {};
    const pick = (d) => { diff = d; for (const k in btns) btns[k].classList.toggle('primary', k === d); };
    let seatsLine = null;
    if (isNet()) {
      const humans = room.players.map((p) => p.name);
      const bots = SEATS - humans.length;
      seatsLine = h('p', { class: 'dp-small' }, 'Team: ' + humans.join(', ') + (bots > 0 ? ' + ' + bots + ' bot' + (bots > 1 ? 's' : '') : '') + '. Everyone watches their own screen and buzzes from their own device.');
      room.push('*', 'lobby', { host: room.me.name });
    }
    const card = h('div', { class: 'dp-card dp-stack mt-setup' },
      h('h2', { class: 'mt-h' }, 'Montage'),
      h('p', { class: 'dp-muted' }, 'Portraits flash by one at a time. Each round, exactly one face comes back. Buzz on the repeat to earn a Piece. Ten wrong buzzes, or a repeat nobody catches, and the team fails.'),
      seatsLine,
      h('div', { class: 'dp-row' },
        btns.normal = h('button', { class: 'dp-btn dp-grow' + (diff === 'normal' ? ' primary' : ''), onclick: () => pick('normal') }, 'Normal · 3 s'),
        btns.hard = h('button', { class: 'dp-btn dp-grow' + (diff === 'hard' ? ' primary' : ''), onclick: () => pick('hard') }, 'Hard · 2.2 s')),
      h('button', { class: 'dp-btn primary block mt-go', onclick: () => play(diff) }, 'Start match'),
      h('button', { class: 'dp-btn ghost block', onclick: () => app.showRules() }, 'Read the rules'));
    app.main.appendChild(card);
  }

  async function play(difficulty) {
    const my = ++runId;
    const alive = () => my === runId;
    const net = isNet();
    lastDiff = difficulty;
    let names, bots;
    if (net) {
      const humans = room.players.slice(0, SEATS);
      seatIds = humans.map((p) => p.id);
      names = humans.map((p) => p.name);
      const extra = DP.botNames(SEATS - names.length + 3).filter((n) => names.indexOf(n) < 0).slice(0, SEATS - names.length);
      names = names.concat(extra);
      while (seatIds.length < SEATS) seatIds.push(null);
      bots = seatIds.map((id) => !id || (id !== 'host' && !room.isOnline(id)));
    } else {
      names = ['You'].concat(DP.botNames(3));
      bots = [false, true, true, true];
    }
    const me = 0;
    const g = E.createGame({ names, bots, difficulty });
    const cfg = g.cfg;
    const gameId = Math.random().toString(36).slice(2, 8);

    const ui = buildUI(names, me);
    const { buzzBtn, log } = ui;
    if (net) {
      const add = log.add; log.add = (m) => { add(m); room.push('*', 'log', String(m)); };
      netGame = g; netLog = log;
    }

    // ---- what remote seats may see (no slideshow data, no repeat position, no bot plans) ----
    let scene = null, banner = null, fx = { seq: 0, chip: null, frame: null }, liveId = 0;
    function viewFor(i) {
      return {
        gameId, me: i, names, bots: g.players.map((p) => p.bot), difficulty: g.difficulty,
        round: g.round, rounds: cfg.rounds, pos: g.pos, strikes: g.strikes, maxStrikes: cfg.maxStrikes,
        pieces: g.players.map((p) => p.pieces), slideMs: cfg.slideMs,
        slideId: liveId, live: liveId > 0 && g.phase === 'playing' && !g.slideOver,
        buzzed: g.buzzed.includes(i),
        scene, banner, fx,
      };
    }
    const sync = () => { if (net) seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); }); };

    const updateStatus = () => { ui.status(g.round, cfg.rounds, g.pos, g.strikes, cfg.maxStrikes, g.players.map((p) => p.pieces)); sync(); };
    const setBanner = (b, kind) => { banner = b ? Object.assign({ kind }, b) : null; ui.setBanner(bannerText(b, names, me), kind); sync(); };
    const effect = (chip, frameKind) => { fx = { seq: fx.seq + 1, chip, frame: frameKind }; if (chip) ui.flashChip(chip[0], chip[1]); if (frameKind) ui.frameFx(frameKind); sync(); };
    const showScene = (sc) => { scene = sc; ui.setScene(sc); sync(); };
    updateStatus();
    log.add('Match starts: ' + cfg.rounds + ' rounds, ' + cfg.maxStrikes + ' wrong buzzes allowed, ' + (cfg.slideMs / 1000) + ' s per portrait.');

    // ---- one slide ----
    let current = null; // { finish, timers }
    function doBuzz(p) {
      if (!current) return;
      const r = E.buzz(g, p);
      if (r.result === 'ignored') return;
      const who = g.players[p].name;
      if (p === me) buzzBtn.disabled = true;
      if (r.result === 'correct') {
        effect([p, 'good'], 'good');
        setBanner({ k: 'correct', p }, 'good');
        log.add('🔔 ' + who + ' buzzed on portrait #' + (g.pos + 1) + ': correct, it repeats #' + (r.origIndex + 1) + '. ' + who + ' gains a Piece.');
        updateStatus();
        current.finish();
      } else {
        effect([p, 'bad'], 'bad');
        setBanner({ k: 'wrong', p, strikes: r.strikes }, 'bad');
        log.add('❌ ' + who + ' buzzed on portrait #' + (g.pos + 1) + ', but it is a new face. Strike ' + r.strikes + '/' + cfg.maxStrikes + '.');
        updateStatus();
        if (r.failed) current.finish();
      }
    }
    buzzBtn.onclick = () => doBuzz(me);
    onBuzzKey = () => { if (!buzzBtn.disabled) doBuzz(me); };
    // Remote buzzes count only for the slide the client saw (a late packet never hits the next face).
    if (net) netBuzz = (seat, slideId) => { if (alive() && current && slideId === liveId && remote(seat)) doBuzz(seat); };

    function runSlide() {
      return new Promise((resolve) => {
        const { face } = E.nextSlide(g);
        const plans = E.planBuzzes(g); // secret: kept in this closure only
        liveId = g.totalSlides;
        ui.frameFx(null);
        banner = null; ui.setBanner('');
        scene = { t: 'slide', face: Object.assign({}, face) }; ui.setScene(scene);
        ui.barStart(cfg.slideMs);
        buzzBtn.disabled = false;
        updateStatus();
        const timers = [];
        let done = false;
        const finish = () => {
          if (done) return; done = true;
          timers.forEach(clearTimeout);
          ui.barFreeze();
          buzzBtn.disabled = true;
          current = null;
          sync();
          resolve();
        };
        current = { finish };
        plans.forEach((b) => timers.push(setTimeout(() => { if (alive()) doBuzz(b.p); }, b.t)));
        timers.push(setTimeout(() => { E.endSlide(g); finish(); }, cfg.slideMs));
      });
    }

    const compareScene = (rd) => ({ t: 'compare', o: rd.origIndex, d: rd.dupIndex, fo: Object.assign({}, rd.slides[rd.origIndex].face), fd: Object.assign({}, rd.slides[rd.dupIndex].face) });

    // ---- main loop ----
    while (alive() && (g.phase === 'ready' || g.phase === 'roundWon')) {
      E.startRound(g);
      liveId = 0;
      ui.barZero();
      banner = null; ui.setBanner('');
      showScene({ t: 'intro', round: g.round });
      updateStatus();
      log.add('— Round ' + (g.round + 1) + ' —');
      await DP.sleep(1800);
      while (alive() && g.phase === 'playing') {
        await runSlide();
        if (!alive()) return;
        if (g.phase === 'playing') { showScene(null); await DP.sleep(220); }
      }
      if (!alive()) return;
      if (g.phase === 'failed') break;
      await DP.sleep(900);
      showScene(compareScene(g.roundData));
      await DP.sleep(2200);
    }
    if (!alive()) return;
    onBuzzKey = null;
    buzzBtn.disabled = true;
    netBuzz = null;

    if (g.phase === 'failed') {
      if (g.failReason === 'missed') {
        effect(null, 'bad');
        setBanner({ k: 'missed' }, 'bad');
        log.add('💥 Portrait #' + (g.pos + 1) + ' was a repeat of #' + (g.roundData.origIndex + 1) + ' and nobody buzzed. The match fails.');
        await DP.sleep(1000);
        showScene(compareScene(g.roundData));
      } else {
        log.add('💥 Ten wrong buzzes. The match fails.');
      }
      await DP.sleep(2200);
      if (!alive()) return;
    } else {
      log.add('🏆 All ' + cfg.rounds + ' repeats caught. Pieces: ' + g.players.map((p) => p.name + ' ' + p.pieces).join(', ') + '.');
    }
    const res = { gameId, names, pieces: g.players.map((p) => p.pieces), phase: g.phase, failReason: g.failReason, round: g.round, strikes: g.strikes, rounds: cfg.rounds, maxStrikes: cfg.maxStrikes };
    netGame = null;
    if (net) {
      room.push('*', 'result', res);
      return showNetResult(res, me);
    }
    showLocalResult(res);
  }

  function showLocalResult(r) {
    const me = r.pieces[0];
    const best = Math.max(...r.pieces.slice(1));
    const tally = r.names.map((n, i) => n + ' ' + r.pieces[i]).join(', ');
    if (r.phase === 'failed') {
      DP.showResult({
        win: false, title: 'Match failed',
        text: (r.failReason === 'missed' ? 'A repeated portrait slipped past everyone in round ' + (r.round + 1) + '.' : 'The team hit ' + r.maxStrikes + ' wrong buzzes.') + ' Pieces earned: ' + tally + '.',
        onAgain: start,
      });
    } else {
      const win = me >= 1 && me >= best;
      DP.showResult({
        win,
        title: win ? 'Prize secured, and you led!' : 'Prize secured, but outscored',
        text: 'The team caught all ' + r.rounds + ' repeats with ' + r.strikes + ' wrong buzz' + (r.strikes === 1 ? '' : 'es') + '. You earned ' + me + ' Piece' + (me === 1 ? '' : 's') + ' (' + tally + ').' + (win ? '' : ' Win by matching or beating every bot.'),
        onAgain: start,
      });
    }
  }

  // ---------- LAN result: every device judges its own seat ----------
  let resultOpen = false;
  function showNetResult(r, seat) {
    const mine = r.pieces[seat];
    const others = r.pieces.filter((_, i) => i !== seat);
    const rank = 1 + others.filter((p) => p > mine).length;
    const tally = r.names.map((n, i) => n + ' ' + r.pieces[i]).join(', ');
    const rankTxt = 'You (' + r.names[seat] + ') placed #' + rank + ' of ' + r.names.length + ' with ' + mine + ' Piece' + (mine === 1 ? '' : 's') + '.';
    let o;
    if (r.phase === 'failed') {
      o = { win: false, title: 'Match failed', text: (r.failReason === 'missed' ? 'A repeated portrait slipped past everyone in round ' + (r.round + 1) + '.' : 'The team hit ' + r.maxStrikes + ' wrong buzzes.') + ' ' + rankTxt + ' Pieces: ' + tally + '.' };
    } else {
      const win = mine >= 1 && others.every((p) => mine >= p);
      o = { win, title: win ? 'Prize secured, and you led!' : 'Prize secured, but outscored',
        text: 'The team caught all ' + r.rounds + ' repeats with ' + r.strikes + ' wrong buzz' + (r.strikes === 1 ? '' : 'es') + '. ' + rankTxt + ' (' + tally + ').' + (win ? '' : ' Win by matching or beating every other player.') };
    }
    resultOpen = true;
    o.onAgain = () => { resultOpen = false; if (room.role === 'host') start(); else DP.toast('Waiting for ' + room.hostName + ' to start the next match…'); };
    DP.showResult(o);
  }
  const closeResult = () => { if (!resultOpen) return; resultOpen = false; document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove()); };

  // ---------- LAN client: render the host's views, send buzzes ----------
  function netClient() {
    let ui = null, cur = null, sentFor = 0, sceneKey = '', bannerKey = '', fxSeq = -1, barId = -1;
    const waitScreen = (text) => {
      ui = null; cur = null; onBuzzKey = null;
      DP.clear(app.main);
      const card = h('div', { class: 'dp-card dp-stack mt-setup' }, h('h2', { class: 'mt-h' }, 'Montage'), h('div'));
      app.main.appendChild(card);
      DPNet.waiting(card.lastChild, text);
    };
    waitScreen('Connected. Waiting for ' + room.hostName + ' to start the match…');
    const canBuzz = () => cur && cur.live && !cur.buzzed && sentFor !== cur.slideId;
    const tryBuzz = () => { if (!canBuzz()) return; sentFor = cur.slideId; ui.buzzBtn.disabled = true; room.send('buzz', { id: cur.slideId }); };
    const pendingLogs = [];

    function render(v) {
      if (!ui || !cur || cur.gameId !== v.gameId) {
        closeResult();
        ui = buildUI(v.names, v.me);
        ui.buzzBtn.onclick = tryBuzz;
        onBuzzKey = tryBuzz;
        sceneKey = ''; bannerKey = ''; fxSeq = -1; barId = -1; sentFor = 0;
        pendingLogs.splice(0).forEach((m) => ui.log.add(m));
      }
      cur = v;
      ui.status(v.round, v.rounds, v.pos, v.strikes, v.maxStrikes, v.pieces);
      const sk = v.scene ? v.scene.t + ':' + (v.scene.t === 'slide' ? v.slideId : v.scene.t === 'intro' ? v.scene.round : v.scene.d) : 'none';
      if (sk !== sceneKey) {
        sceneKey = sk;
        ui.setScene(v.scene);
        if (v.scene && v.scene.t === 'slide') ui.frameFx(null);
        if (v.scene && v.scene.t === 'intro') ui.barZero();
      }
      const bk = v.banner ? JSON.stringify(v.banner) : '';
      if (bk !== bannerKey) { bannerKey = bk; ui.setBanner(bannerText(v.banner, v.names, v.me), v.banner ? v.banner.kind : null); }
      if (v.fx.seq !== fxSeq) {
        if (fxSeq >= 0 || v.fx.seq > 0) { if (v.fx.chip) ui.flashChip(v.fx.chip[0], v.fx.chip[1]); if (v.fx.frame) ui.frameFx(v.fx.frame); }
        fxSeq = v.fx.seq;
      }
      if (v.live && barId !== v.slideId) { barId = v.slideId; ui.barStart(v.slideMs); }
      else if (!v.live && barId === v.slideId && barId > 0) { barId = -2; ui.barFreeze(); }
      ui.buzzBtn.disabled = !canBuzz();
    }

    room.on('view', render);
    room.on('log', (m) => { if (ui) ui.log.add(m); else pendingLogs.push(m); });
    room.on('result', (r) => { if (cur && cur.gameId === r.gameId) { cur = Object.assign({}, cur, { live: false }); if (ui) ui.buzzBtn.disabled = true; } showNetResult(r, cur ? cur.me : Math.max(0, (room.players || []).findIndex((p) => p.id === room.me.id))); });
    room.on('lobby', () => { closeResult(); waitScreen(room.hostName + ' is choosing the difficulty for the next match…'); });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-montage', min: 2, max: SEATS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') {
      room.on('buzz', (fromId, data) => { const seat = seatIds.indexOf(fromId); if (netBuzz && seat > 0 && data && typeof data.id === 'number') netBuzz(seat, data.id); });
      room.onPeer((e) => {
        const seat = seatIds.indexOf(e.id);
        if (seat <= 0 || !netGame) return;
        netGame.players[seat].bot = e.type === 'leave';
        if (netLog) netLog.add(e.type === 'leave' ? '📴 ' + e.name + ' disconnected. A bot watches for them until they return.' : '📶 ' + e.name + ' is back.');
      });
      start();
    } else netClient();
  })();
})();
