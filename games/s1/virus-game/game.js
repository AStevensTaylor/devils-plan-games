(function () {
  'use strict';
  const { h } = DP;
  const E = window.VirusEngine;
  const R = E.ROLES;

  const RULES = `
<p><strong>Goal:</strong> 12 players sit in a ring of numbered seats (1 to 12; seat 12 is next to seat 1). Each one secretly holds a role, and every role has its own goal. There is no voting. Information comes from public statements, investigations and the identities of the dead.</p>
<h3>Roles</h3>
<ul>
<li>💣 <b>Terrorists (2)</b> know each other. Each has <b>1 bullet</b> and <b>1 virus</b> to use once per game, and the two share <b>1 antidote</b> that cures one infected player. They win if every non-terrorist is dead except the hidden antibody carrier. They win even if they die along the way. <i>Pieces: 4 each.</i></li>
<li>🎭 <b>Fanatic (1)</b> is neutral and wants to die early, by any cause. <i>Pieces: 3 for dying in round 1, 2 for rounds 2 to 3, 1 for round 4, 0 after that or for surviving.</i></li>
<li>👮 <b>Officer (1)</b> is neutral and has a fresh bullet every round. <i>Pieces: if both terrorists are dead and the Officer shot at least one of them, 4 if the second died by round 2, 3 by round 3, 2 by round 4, 1 by round 5.</i></li>
<li>📰 <b>Journalist (1)</b> investigates one player each round and learns their exact role. Antibodies are never shown. The Journalist does not know who the Officer is, so they can only pass on what they learn by saying it publicly.</li>
<li>🔬 <b>Researchers (2)</b> know each other. Each round they run a development mission with one player. If that player is the antibody carrier, the mission succeeds. <b>Two successful missions complete the cure.</b></li>
<li>🙂 <b>Citizens (5)</b> have no powers. One of them secretly carries <b>antibodies</b> and doesn't know it. The carrier can catch and spread the virus but never dies of it. They recover right after passing it on.</li>
</ul>
<h3>Each round</h3>
<ol>
<li><b>Talk.</b> Living players speak one at a time, and the first speaker moves one seat along each round. Each player may stay quiet, <i>claim a role</i>, <i>accuse</i> someone, or <i>report</i> an investigation result as the Journalist. <b>Anyone may lie.</b></li>
<li><b>Secret actions.</b> Everyone acts at the same time. Every player may also use a one-time private <b>infection check</b>, which shows whether they are infected at the start of the round.</li>
<li><b>Resolution</b>, in this order: checks and investigations → all shots (everyone who was shot dies, and their role is revealed) → antidote → virus injections → research mission → virus spread → virus deaths.</li>
<li><b>Announcement.</b> Everyone learns the deaths and roles, the number of living infected players (not who they are), and the cure progress.</li>
</ol>
<h3>The virus</h3>
<ul>
<li>A newly infected player passes the virus to the nearest living player on each side at the end of that round. Each newly infected player passes it on once in the same way, so it travels around the ring like a wave.</li>
<li>An infected player dies at the end of the <b>second round after</b> they were infected, unless cured first. For example, someone infected in round 1 dies at the end of round 3.</li>
<li>Only the terrorists' antidote, or the finished cure, can heal an infected player.</li>
</ul>
<h3>End of the game</h3>
<ul>
<li><b>Cure complete</b> → the citizen side wins, and the virus is wiped out at once.</li>
<li><b>Everyone dead except the terrorists and the antibody carrier</b> → the terrorists win.</li>
<li><b>Both terrorists dead</b> → the citizen side wins.</li>
<li>After round 8, if no one has won, the terrorists have failed and the citizen side wins.</li>
</ul>
<p><b>Citizen-side pieces</b> (Citizens, Researchers, Journalist): 1 for a citizen-side win, +1 if alive at the end, and +1 for each Researcher if the cure was completed.</p>
<h3>House rules (gaps filled for this version)</h3>
<ul>
<li>The Researchers run <b>one joint mission</b> per round. If you are a Researcher, you choose it. Only one success can count per round.</li>
<li>Dead players leave the ring. The virus jumps over their empty seats to the next living player.</li>
<li>Shots are simultaneous, so a player who is shot still carries out their own action that round.</li>
<li>If several people shoot the same player, they still die only once. Shooters are never revealed.</li>
<li>The terrorists know where they planted the virus. If someone outlives their expected virus death, the terrorists work out that this player carries the antibodies.</li>
<li>The game lasts at most 8 rounds.</li>
<li><b>Your result:</b> Terrorist: your team wins. Fanatic: you earn 2 or more pieces. Officer: you earn at least 1 piece. Everyone else: the citizen side wins.</li>
</ul>`;

  const app = DP.mount({ id: 's1-virus-game', rules: RULES });

  const ROLE_HELP = {
    terrorist: 'Kill everyone except the antibody carrier. You have 1 bullet and 1 virus, and your team shares 1 antidote.',
    fanatic: 'Get yourself killed as early as possible. Bait the shooters, and lying is allowed.',
    officer: 'Shoot both terrorists, ideally by round 2 to 4. You get a bullet every round, so choose carefully.',
    journalist: 'Investigate one player each round. Reveal what you find publicly, but expect the terrorists to come after you.',
    researcher: 'Find the antibody carrier. Your team runs one mission a round, and two successes complete the cure.',
    citizen: 'You have no powers. Watch the talk, make claims or accusations, and survive. One citizen secretly has antibodies.',
  };
  const REASON_TEXT = { cure: 'The cure was completed.', eliminated: 'Both terrorists were killed.', wipeout: 'The terrorists wiped everyone out.', timeout: 'The terrorists ran out of time.' };

  let gen = 0;
  let fast = false;
  let chosenRole = 'random';
  let room = null; // DPNet room in network play

  const wait = (ms) => DP.sleep(fast ? Math.round(ms / 5) : ms);

  function start() {
    gen++;
    DP.clear(app.main);
    const roleBtns = [['random', '🎲', 'Random']].concat(Object.keys(R).map((k) => [k, R[k].emoji, R[k].name]));
    const grid = h('div', { class: 'vg-roles' });
    const paint = () => {
      DP.clear(grid);
      roleBtns.forEach(([k, e, n]) => grid.appendChild(h('button', {
        class: 'dp-btn' + (chosenRole === k ? ' sel' : ''), type: 'button', 'aria-pressed': chosenRole === k ? 'true' : 'false',
        onclick: () => { chosenRole = k; paint(); },
      }, e + ' ' + n)));
    };
    paint();
    app.main.appendChild(h('div', { class: 'dp-stack' },
      h('div', { class: 'dp-card' },
        h('h2', null, '🦠 The Virus Game'),
        h('p', { class: 'dp-muted' }, 'Twelve seats in a ring. Two terrorists, one virus wave, and no voting. Choose the role you want to play, or let the cards decide.'),
        grid),
      h('button', { class: 'dp-btn primary block', onclick: () => play(chosenRole) }, 'Draw seats and begin'),
      h('button', { class: 'dp-btn ghost block', onclick: () => app.showRules() }, 'Read the rules')));
  }

  /**
   * The table UI. It renders only a *view* (what one seat may know, see viewFor), so the same code
   * draws the local game, the host's screen and every LAN client's screen.
   * V = { gid, me, net, round, phase, speaking, reveal, note, players[{seat,name,alive,diedRound,cause,role|null}],
   *       self{role,alive,checked,bulletUsed,virusUsed,notes}, infected, progress, statements, av, checkResult,
   *       terrorist only: antidoteUsed, shadow, terrorCarrier; researcher only: researchCarrier, failed;
   *       officer only: officerTerrorKills; after the game: carrier }
   */
  function makeTable(opts) {
    const isClient = !!(opts && opts.isClient);
    DP.clear(app.main);
    const status = h('div', { class: 'dp-status' });
    const ring = h('div', { class: 'vg-ring', role: 'group', 'aria-label': 'Seats' });
    const secret = h('div', { class: 'dp-card vg-secret' });
    const panel = h('div', { class: 'dp-card vg-panel' });
    const logWrap = h('div');
    app.main.appendChild(h('div', { class: 'dp-stack' }, status, ring, panel, secret, logWrap));
    const log = DP.log(logWrap);
    const say = (text, cls) => log.add(h('span', { class: cls || 'vg-pub' }, text));
    let V = null;

    const seatName = (p) => (V.net && p.seat === V.me ? 'You' : p.name);

    function renderStatus() {
      DP.clear(status);
      const aliveN = V.players.filter((p) => p.alive).length;
      const me = V.self;
      status.append(
        h('span', { class: 'dp-pill accent' }, 'Round ' + V.round),
        h('span', { class: 'dp-pill' }, (V.net ? 'You #' + (V.me + 1) + ' · ' : '') + R[me.role].emoji + ' ' + R[me.role].name + (me.alive ? '' : ' ☠')),
        h('span', { class: 'dp-pill' }, '👥 ' + aliveN + '/12'),
        h('span', { class: 'dp-pill bad' }, '🦠 ' + V.infected),
        h('span', { class: 'dp-pill good' }, '💉 ' + V.progress + '/2'));
      if (!isClient) status.append(h('button', { class: 'dp-btn small', 'aria-pressed': fast ? 'true' : 'false', onclick: () => { fast = !fast; renderStatus(); } }, fast ? '⏩ Fast' : '▶ Normal'));
    }

    function lastClaim(s) {
      let c = null;
      for (const x of V.statements) if (x.seat === s) {
        if (x.type === 'claim') c = x.role;
        if (x.type === 'report') c = 'journalist';
      }
      return c;
    }

    function renderRing() {
      DP.clear(ring);
      const me = V.self;
      const center = h('div', { class: 'vg-center' },
        h('div', { class: 'vg-round' }, 'Round ' + V.round + ' · ' + V.phase),
        h('div', { class: 'vg-big' }, '🦠 ' + V.infected + ' infected'),
        h('div', { class: 'dp-small dp-muted' }, 'Cure ' + V.progress + '/2'));
      ring.appendChild(center);
      V.players.forEach((p) => {
        const isMe = p.seat === V.me;
        const ang = (p.seat / E.N) * Math.PI * 2 - Math.PI / 2;
        const rad = 39;
        const kr = p.role;
        const isMate = !isMe && kr && p.alive && ((me.role === 'terrorist' && kr === 'terrorist') || (me.role === 'researcher' && kr === 'researcher'));
        const cls = ['vg-seat', isMe ? 'me' : '', isMate ? 'mate' : '', p.alive ? '' : 'dead', V.speaking === p.seat ? 'speaking' : ''].join(' ');
        const claim = lastClaim(p.seat);
        let emo = kr ? R[kr].emoji : '❔';
        if (!p.alive && kr) emo = '☠' + R[kr].emoji;
        const badges = [];
        if (claim && p.alive && !(kr && !isMe && (isMate || me.notes[p.seat]))) badges.push(h('span', { class: 'vg-badge', title: 'Claims ' + R[claim].name }, R[claim].emoji + '?'));
        if (p.alive && me.role === 'terrorist' && V.shadow && V.shadow[p.seat] != null && !V.reveal) badges.push(h('span', { class: 'vg-badge left', title: 'Projected infected' }, '🦠'));
        if (p.alive && me.role === 'terrorist' && V.terrorCarrier === p.seat) badges.push(h('span', { class: 'vg-badge left' }, '🧬'));
        if (p.alive && me.role === 'researcher' && V.researchCarrier === p.seat) badges.push(h('span', { class: 'vg-badge left' }, '🧬'));
        if (V.reveal && p.seat === V.carrier) badges.push(h('span', { class: 'vg-badge left' }, '🧬'));
        const label = 'Seat ' + (p.seat + 1) + ', ' + p.name + (isMe && V.net ? ' (you)' : '') + (p.alive ? '' : ', dead') + (kr ? ', ' + R[kr].name : '');
        ring.appendChild(h('button', {
          class: cls, type: 'button', 'aria-label': label,
          style: { left: (50 + rad * Math.cos(ang)) + '%', top: (50 + rad * Math.sin(ang)) + '%' },
          onclick: () => seatInfo(p.seat),
        },
        h('span', { class: 'vg-num' }, '#' + (p.seat + 1)),
        h('span', { class: 'vg-emo' }, emo),
        h('span', { class: 'vg-name' }, seatName(p)), badges));
      });
    }

    function seatInfo(s) {
      const p = V.players[s];
      const kr = p.role;
      const lines = [];
      lines.push('<p><b>Seat ' + (s + 1) + ': ' + DP.esc(p.name) + (V.net && s === V.me ? ' (you)' : '') + '</b>' + (p.alive ? '' : ' (died in round ' + p.diedRound + ', ' + (p.cause === 'shot' ? 'shot' : 'virus') + ')') + '</p>');
      if (kr) lines.push('<p>Known role: ' + R[kr].emoji + ' ' + R[kr].name + '</p>');
      else lines.push('<p class="dp-muted">Role unknown to you.</p>');
      const mine = V.statements.filter((x) => x.seat === s);
      const about = V.statements.filter((x) => x.target === s && x.seat !== s);
      if (mine.length) lines.push('<h3>Said</h3><ul>' + mine.map((x) => '<li>R' + x.round + ': ' + DP.esc(E.describeStatement(V, x)) + '</li>').join('') + '</ul>');
      if (about.length) lines.push('<h3>Said about them</h3><ul>' + about.map((x) => '<li>R' + x.round + ': ' + DP.esc(E.describeStatement(V, x)) + '</li>').join('') + '</ul>');
      if (!mine.length && !about.length) lines.push('<p class="dp-muted">No statements yet.</p>');
      DP.modal({ title: 'Seat ' + (s + 1), html: lines.join('') });
    }

    function renderSecret() {
      DP.clear(secret);
      const me = V.self;
      const items = [];
      items.push(h('li', null, ROLE_HELP[me.role]));
      const mates = V.players.filter((p) => p.seat !== V.me && p.role === me.role && (me.role === 'terrorist' || me.role === 'researcher'));
      mates.forEach((m) => items.push(h('li', null, 'Partner: Seat ' + (m.seat + 1) + ' (' + m.name + ')' + (m.alive ? '' : ' ☠'))));
      if (me.role === 'terrorist') {
        items.push(h('li', null, 'Bullet: ' + (me.bulletUsed ? 'used' : 'ready') + ' · Virus: ' + (me.virusUsed ? 'used' : 'ready') + ' · Team antidote: ' + (V.antidoteUsed ? 'used' : 'ready')));
        const proj = V.players.filter((p) => p.alive && V.shadow && V.shadow[p.seat] != null);
        items.push(h('li', null, 'Projected infected (🦠): ' + (proj.length ? proj.map((p) => '#' + (p.seat + 1) + ' (dies end of R' + (V.shadow[p.seat] + E.CFG.life) + ')').join(', ') : 'none')));
        if (V.terrorCarrier != null) items.push(h('li', null, '🧬 Antibody carrier: Seat ' + (V.terrorCarrier + 1)));
      }
      if (me.role === 'journalist') {
        const ks = Object.keys(me.notes);
        items.push(h('li', null, 'Findings: ' + (ks.length ? ks.map((t) => '#' + (+t + 1) + ' ' + R[me.notes[t]].emoji + ' ' + R[me.notes[t]].name).join(', ') : 'none yet')));
      }
      if (me.role === 'researcher') {
        const failed = V.failed || [];
        items.push(h('li', null, 'No antibodies: ' + (failed.length ? failed.map((t) => '#' + (t + 1)).join(', ') : 'none tested')));
        if (V.researchCarrier != null) items.push(h('li', null, '🧬 Antibody carrier: Seat ' + (V.researchCarrier + 1)));
      }
      if (me.role === 'officer') items.push(h('li', null, 'Terrorists you have shot: ' + (V.officerTerrorKills || 0)));
      items.push(h('li', null, 'Infection check: ' + (me.checked ? V.checkResult || 'used' : 'unused')));
      secret.append(h('strong', null, '🔒 Your secret: ' + R[me.role].emoji + ' ' + R[me.role].name + ' (Seat ' + (V.me + 1) + (V.net ? ', you' : '') + ')'), h('ul', null, items));
    }

    function renderAll(v) { V = v; renderStatus(); renderRing(); renderSecret(); }

    function seatOptions(filter, noneLabel) {
      const opts = [];
      if (noneLabel) opts.push(h('option', { value: '' }, noneLabel));
      V.players.forEach((p) => { if (p.alive && filter(p)) opts.push(h('option', { value: String(p.seat) }, '#' + (p.seat + 1) + ' ' + p.name)); });
      return opts;
    }
    const roleOptions = () => Object.keys(R).map((k) => h('option', { value: k }, R[k].emoji + ' ' + R[k].name));
    const field = (label, control) => h('div', { class: 'vg-field' }, h('label', null, label), control);

    function talkForm(v) {
      if (v) renderAll(v);
      return new Promise((resolve) => {
        DP.clear(panel);
        const type = h('select', { class: 'dp-input', 'aria-label': 'Statement type' },
          h('option', { value: 'silent' }, 'Stay quiet'),
          h('option', { value: 'claim' }, 'Claim a role'),
          h('option', { value: 'accuse' }, 'Accuse someone of being a Terrorist'),
          h('option', { value: 'report' }, 'Report as Journalist: "Seat X is …"'));
        const target = h('select', { class: 'dp-input', 'aria-label': 'Target seat' }, seatOptions((p) => p.seat !== V.me));
        const role = h('select', { class: 'dp-input', 'aria-label': 'Role' }, roleOptions());
        const fTarget = field('Who', target);
        const fRole = field('Role', role);
        const sync = () => {
          fTarget.classList.toggle('dp-hidden', !(type.value === 'accuse' || type.value === 'report'));
          fRole.classList.toggle('dp-hidden', !(type.value === 'claim' || type.value === 'report'));
        };
        type.addEventListener('change', sync); sync();
        const form = h('form', {
          onsubmit: (e) => {
            e.preventDefault();
            const x = { type: type.value };
            if (x.type === 'accuse' || x.type === 'report') x.target = +target.value;
            if (x.type === 'claim' || x.type === 'report') x.role = role.value;
            resolve(x);
          },
        }, h('strong', null, '💬 Your turn to speak'), field('Statement', type), fTarget, fRole,
        h('button', { class: 'dp-btn primary block', type: 'submit' }, 'Speak'));
        panel.appendChild(form);
        type.focus();
      });
    }

    function actionForm(v) {
      if (v) renderAll(v);
      return new Promise((resolve) => {
        DP.clear(panel);
        const me = V.self;
        const av = V.av || {};
        const rows = []; const get = {};
        const notMe = (p) => p.seat !== V.me;
        if (av.shoot) { const s = h('select', { class: 'dp-input' }, seatOptions(notMe, '— hold fire —')); rows.push(field(me.role === 'officer' ? '👮 Shoot (every round)' : '🔫 Use your bullet (once)', s)); get.shoot = s; }
        if (av.virus) { const s = h('select', { class: 'dp-input' }, seatOptions(notMe, '— keep the virus —')); rows.push(field('🦠 Inject the virus (once)', s)); get.virus = s; }
        if (av.antidote) { const s = h('select', { class: 'dp-input' }, seatOptions(() => true, '— keep the antidote —')); rows.push(field('💉 Give the team antidote (once)', s)); get.antidote = s; }
        if (av.investigate) { const s = h('select', { class: 'dp-input' }, seatOptions((p) => notMe(p) && me.notes[p.seat] == null, '— skip —')); rows.push(field('📰 Investigate', s)); get.investigate = s; }
        if (av.research) {
          const s = h('select', { class: 'dp-input' }, seatOptions((p) => notMe(p) && p.role !== 'researcher', '— skip —'));
          const rc = V.researchCarrier;
          if (rc != null && V.players[rc].alive) s.value = String(rc);
          rows.push(field('🔬 Development mission with', s)); get.research = s;
        }
        let chk = null;
        if (av.check) {
          chk = h('select', { class: 'dp-input' }, h('option', { value: '' }, 'No, save it'), h('option', { value: '1' }, 'Yes, check me now'));
          rows.push(field('🩺 Use your one infection check?', chk));
        }
        if (me.role === 'researcher' && !av.research) rows.push(h('p', { class: 'dp-muted dp-small' }, 'Your partner leads the mission this round.'));
        if (rows.length === (chk ? 1 : 0) && !['researcher'].includes(me.role)) rows.unshift(h('p', { class: 'dp-muted dp-small' }, 'You have no special action. Wait out the night.'));
        const form = h('form', {
          onsubmit: (e) => {
            e.preventDefault();
            const a = {};
            for (const k in get) if (get[k].value !== '') a[k] = +get[k].value;
            if (chk && chk.value === '1') a.check = true;
            resolve(a);
          },
        }, h('strong', null, '🌙 Secret actions'), rows, h('button', { class: 'dp-btn primary block', type: 'submit' }, 'Lock in'));
        panel.appendChild(form);
        const first = form.querySelector('select, button'); if (first) first.focus();
      });
    }

    function waitingPanel(text) {
      DP.clear(panel);
      panel.appendChild(h('div', { class: 'dp-row' }, h('span', { class: 'dp-muted' }, text)));
    }

    return { renderAll, talkForm, actionForm, waitingPanel, say, panel };
  }

  function roleIntroHtml(v) {
    const role = v.self.role;
    return '<p>You are in <b>Seat ' + (v.me + 1) + '</b>.</p><p>' + DP.esc(ROLE_HELP[role]) + '</p>' +
      (role === 'terrorist' || role === 'researcher' ? '<p>Your partner is marked with a blue border on the ring.</p>' : '');
  }

  /** Result for one seat, from the final state. */
  function resultFor(st, seat, net) {
    const me = st.players[seat];
    const sc = E.scores(st);
    const myPieces = sc[seat];
    let win;
    if (me.role === 'terrorist') win = st.winner === 'terrorists';
    else if (me.role === 'fanatic') win = myPieces >= 2;
    else if (me.role === 'officer') win = myPieces >= 1;
    else win = st.winner === 'citizens';
    const reasonText = REASON_TEXT[st.reason];
    const rows = st.players.map((p) => '<tr class="' + (p.seat === seat ? 'me' : '') + '"><td>#' + (p.seat + 1) + '</td><td>' + DP.esc(p.name) + (net && p.seat === seat ? ' (you)' : '') + (p.seat === st.carrier ? ' 🧬' : '') + '</td><td>' + R[p.role].emoji + ' ' + R[p.role].name + '</td><td>' + (p.alive ? 'alive' : '☠ R' + p.diedRound) + '</td><td>' + sc[p.seat] + '</td></tr>').join('');
    const html = '<p><b>' + (st.winner === 'terrorists' ? 'The terrorists win.' : 'The citizen side wins.') + '</b> ' + reasonText + '</p>' +
      '<p>You were the ' + R[me.role].emoji + ' ' + R[me.role].name + (net ? ' in Seat ' + (seat + 1) : '') + ' and earned <b>' + myPieces + ' piece' + (myPieces === 1 ? '' : 's') + '</b>.</p>' +
      '<table class="vg-table"><tr><th>Seat</th><th>Name</th><th>Role</th><th>Fate</th><th>Pieces</th></tr>' + rows + '</table>' +
      '<p class="dp-small dp-muted">🧬 = antibody carrier</p>';
    return { win, title: win ? 'You win, ' + R[me.role].name + '!' : 'You lose, ' + R[me.role].name, html };
  }

  /**
   * Runs one game. Local: one human (roleChoice) and 11 bots. Network (net = true, this device hosts):
   * every room player gets a random seat, the remaining seats are bots, remote seats are asked over DPNet.
   */
  async function play(roleChoice, net) {
    const myGen = ++gen;
    const alive = () => myGen === gen;
    const seatIds = new Array(E.N).fill(null); // net: DPNet player id per seat ('host' = this device)
    let mySeat;
    const allNames = [];
    if (!net) {
      const names = DP.botNames(E.N - 1);
      mySeat = DP.randInt(0, E.N - 1);
      for (let i = 0, j = 0; i < E.N; i++) allNames.push(i === mySeat ? 'You' : names[j++]);
    } else {
      const seats = DP.shuffle(Array.from({ length: E.N }, (_, i) => i));
      room.players.forEach((pl, i) => { seatIds[seats[i]] = pl.id; });
      mySeat = seats[0];
      const taken = room.players.map((pl) => pl.name);
      const bots = DP.botNames(E.N + room.players.length).filter((n) => !taken.includes(n)).slice(0, E.N - room.players.length);
      room.push('*', 'result', null); // a reconnecting client must not see the previous result
      for (let i = 0, j = 0; i < E.N; i++) allNames.push(seatIds[i] ? room.players.find((pl) => pl.id === seatIds[i]).name : bots[j++]);
    }
    const st = E.newGame({ names: allNames, humanSeat: net ? -1 : mySeat, humanRole: !net && roleChoice !== 'random' ? roleChoice : null });
    if (net) seatIds.forEach((id, s) => { if (id) st.players[s].human = true; });
    const me = st.players[mySeat];
    const remote = (s) => net && seatIds[s] != null && seatIds[s] !== 'host';
    const humanSeats = () => st.players.filter((p) => p.alive && (p.seat === mySeat || remote(p.seat))).map((p) => p.seat);
    const ui = { phase: 'Talk', speaking: null, reveal: false, note: '', checkResult: {} };

    /** Everything seat s may know. Other players' roles appear only if dead, a teammate, or investigated. */
    function viewFor(s) {
      const p = st.players[s];
      const k = E.known(st, s);
      const v = {
        gid: myGen, me: s, net: !!net, round: st.round, phase: ui.phase, speaking: ui.speaking, reveal: ui.reveal, note: ui.note,
        players: st.players.map((q) => ({ seat: q.seat, name: q.name, alive: q.alive, diedRound: q.diedRound, cause: q.cause, role: ui.reveal ? q.role : (k[q.seat] || null) })),
        self: { role: p.role, alive: p.alive, checked: p.checked, bulletUsed: p.bulletUsed, virusUsed: p.virusUsed, notes: Object.assign({}, p.notes) },
        infected: E.infectedCount(st), progress: st.research.progress,
        statements: st.statements.map((x) => ({ round: x.round, seat: x.seat, type: x.type, target: x.target, role: x.role })),
        av: E.availableActions(st, s), checkResult: ui.checkResult[s] || null,
      };
      if (p.role === 'terrorist') { v.antidoteUsed = st.antidoteUsed; v.shadow = st.shadow.slice(); v.terrorCarrier = st.terrorCarrier; }
      if (p.role === 'researcher') { v.researchCarrier = st.research.carrier; v.failed = st.research.failed.slice(); }
      if (p.role === 'officer') v.officerTerrorKills = st.officerTerrorKills;
      if (ui.reveal) v.carrier = st.carrier;
      return JSON.parse(JSON.stringify(v));
    }

    // ----- Layout -----
    const T = makeTable({ isClient: false });
    const renderAll = () => {
      T.renderAll(viewFor(mySeat));
      if (net) seatIds.forEach((id, s) => { if (remote(s)) room.push(id, 'view', viewFor(s)); });
    };
    const say = (text, cls) => { T.say(text, cls); if (net) room.push('*', 'log', { text, cls: cls || null }); };
    const sayTo = (s, text, cls) => {
      if (s === mySeat) T.say(text, cls);
      else if (remote(s)) room.push(seatIds[s], 'log', { text, cls: cls || null });
    };
    const waitingPanel = (text) => { ui.note = text; T.waitingPanel(text); };

    // ----- Main loop -----
    renderAll();
    for (const s of (net ? st.players.filter((p) => seatIds[p.seat]).map((p) => p.seat) : [mySeat])) {
      const p = st.players[s];
      sayTo(s, 'You drew Seat ' + (s + 1) + '. Your role: ' + R[p.role].emoji + ' ' + R[p.role].name + '.', 'vg-priv');
      if (p.role === 'terrorist' || p.role === 'researcher') {
        const m = st.players.find((q) => q.seat !== s && q.role === p.role);
        sayTo(s, '🔒 Your partner is Seat ' + (m.seat + 1) + ' (' + m.name + ').', 'vg-priv');
      }
    }
    const intro = DP.modal({
      title: 'Your role: ' + R[me.role].emoji + ' ' + R[me.role].name,
      html: roleIntroHtml(viewFor(mySeat)),
      buttons: [{ label: 'Begin', value: true, primary: true }],
    });
    if (!net) await intro; // in network play the others shouldn't wait for the host to close it
    if (!alive()) return;

    while (!st.over) {
      // Talk
      ui.phase = 'Talk'; renderAll();
      say('— Round ' + st.round + ': talk —', 'vg-round');
      for (const s of E.talkOrder(st)) {
        if (!alive()) return;
        ui.speaking = s;
        ui.note = st.players[s].name + ' is speaking…';
        renderAll();
        let x;
        if (s === mySeat) {
          x = await T.talkForm();
          if (!alive()) return;
        } else if (remote(s)) {
          waitingPanel(st.players[s].name + ' is speaking…');
          x = await room.ask(seatIds[s], 'talk', viewFor(s), { fallback: () => E.botStatement(st, s) });
          if (!alive()) return;
        } else {
          waitingPanel(st.players[s].name + ' is speaking…');
          await wait(550);
          if (!alive()) return;
          x = E.botStatement(st, s);
        }
        let rec;
        try { rec = E.addStatement(st, s, cleanStatement(x)); } catch (e) { rec = E.addStatement(st, s, { type: 'silent' }); }
        say(E.describeStatement(st, rec));
      }
      ui.speaking = null;

      // Actions (simultaneous and secret: every human is asked at once)
      ui.phase = 'Night'; ui.note = '🌙 Night. Everyone is choosing secret actions…'; renderAll();
      const acts = {};
      if (net) {
        await Promise.all(humanSeats().map(async (s) => {
          if (s === mySeat) {
            const a = await T.actionForm();
            if (alive()) waitingPanel('🌙 Locked in. Waiting for the others…');
            acts[s] = a;
          } else {
            const a = await room.ask(seatIds[s], 'act', viewFor(s), { fallback: () => E.botActions(st, s, {}) });
            acts[s] = cleanActions(st, s, a);
          }
        }));
        if (!alive()) return;
      } else if (me.alive) {
        acts[mySeat] = await T.actionForm();
        if (!alive()) return;
      }
      waitingPanel('🌙 Night falls. Secret actions are resolving…');
      if (net) renderAll();
      for (const p of st.players) if (p.alive && !p.human) acts[p.seat] = E.botActions(st, p.seat, acts);
      await wait(900);
      if (!alive()) return;
      const res = E.resolveRound(st, acts);
      for (const s in res.priv) {
        const seat = +s;
        if (seat !== mySeat && !remote(seat)) continue;
        for (const m of res.priv[s]) {
          if (m.startsWith('Infection check')) ui.checkResult[seat] = m.includes('INFECTED') ? 'infected in R' + res.round : 'clean in R' + res.round;
          sayTo(seat, '🔒 ' + m, 'vg-priv');
        }
      }
      for (const m of res.pub) { say(m); await wait(350); if (!alive()) return; }
      renderAll();
      for (const p of st.players) {
        if (p.alive || p.diedRound !== res.round || !(p.seat === mySeat || remote(p.seat))) continue;
        sayTo(p.seat, 'You are dead. The rest of the game plays out without you.', 'vg-priv');
        if (p.seat === mySeat) DP.toast('☠ You died in round ' + res.round);
      }
      await wait(500);
      if (!alive()) return;
    }

    // ----- End -----
    ui.reveal = true; ui.phase = 'Game over';
    waitingPanel((st.winner === 'terrorists' ? '💣 Terrorists win. ' : '🙂 Citizen side wins. ') + REASON_TEXT[st.reason]);
    renderAll();
    await wait(600);
    if (!alive()) return;
    if (net) seatIds.forEach((id, s) => { if (remote(s)) room.push(id, 'result', resultFor(st, s, true)); });
    const r = resultFor(st, mySeat, net);
    DP.showResult({ win: r.win, title: r.title, html: r.html, onAgain: net ? () => play(null, true) : start });
  }

  /** Statement from a remote device: keep only known fields (addStatement validates the rest). */
  function cleanStatement(x) {
    if (!x || typeof x !== 'object') return { type: 'silent' };
    const out = { type: String(x.type) };
    if (Number.isInteger(x.target)) out.target = x.target;
    if (typeof x.role === 'string') out.role = x.role;
    return out;
  }

  /** Actions from a remote device: keep only known fields; anything illegal means "do nothing". */
  function cleanActions(st, s, a) {
    if (!a || typeof a !== 'object') return {};
    const out = {};
    for (const k of ['shoot', 'virus', 'antidote', 'investigate', 'research']) if (Number.isInteger(a[k])) out[k] = a[k];
    if (a.check === true) out.check = true;
    try { E.validateAction(st, s, out); return out; } catch (e) { return {}; }
  }

  // ---------- LAN client: render the host's views, answer its asks ----------
  function netClient() {
    let T = makeTable({ isClient: true });
    let V = null, gid = null, formOpen = false;
    T.waitingPanel('Connected. Waiting for ' + (room.hostName || 'the host') + ' to start…');
    const draw = () => { T.renderAll(V); if (!formOpen) T.waitingPanel(V.note || 'Waiting…'); };
    const apply = (v) => {
      if (v.gid !== gid) {
        if (gid != null) { // a new game in the same room: drop the old result dialog and start a fresh table
          document.querySelectorAll('.dp-modal-backdrop').forEach((b) => b.remove());
          T = makeTable({ isClient: true });
        }
        gid = v.gid; formOpen = false;
        DP.modal({ title: 'Your role: ' + R[v.self.role].emoji + ' ' + R[v.self.role].name, html: roleIntroHtml(v), buttons: [{ label: 'Begin', value: true, primary: true }] });
      }
      V = v;
    };
    room.on('view', (v) => { apply(v); draw(); });
    room.on('log', (m) => { if (m && m.text) T.say(m.text, m.cls || undefined); });
    room.on('result', (r) => r && DP.showResult({ win: r.win, title: r.title, html: r.html, onAgain: () => DP.toast('Waiting for the host to start the next game…') }));
    room.on('cancel', () => { formOpen = false; if (V) draw(); });
    room.onAsk('talk', async (v) => {
      apply(v); formOpen = true;
      const x = await T.talkForm(v);
      formOpen = false; T.waitingPanel('Waiting…');
      return x;
    });
    room.onAsk('act', async (v) => {
      apply(v); formOpen = true;
      const a = await T.actionForm(v);
      formOpen = false; T.waitingPanel('🌙 Locked in. Waiting for the others…');
      return a;
    });
  }

  (async () => {
    const r = await DPNet.setup({ id: 's1-virus-game', min: 2, max: 8 });
    if (!r) return start();
    room = r;
    if (room.role === 'host') play(null, true); else netClient();
  })();
})();
