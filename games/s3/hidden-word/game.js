(function () {
  'use strict';
  const { h } = DP;
  const E = window.HiddenWordEngine;
  const GAME_ID = 's3-hidden-word';

  const RULES = `
<p><strong>Goal:</strong> finish with the most points. Earn points by keeping your own hidden word hidden while you give clues, and by guessing the other players' hidden words.</p>
<h3>Setup</h3>
<ul>
<li>5 players: You and 4 bots. In online play, other people take bot seats, each on their own device.</li>
<li>Each round, 25 words are laid out face up on the board. Every player secretly gets an <strong>envelope</strong> of 5 of those words, and no word is in two envelopes.</li>
<li>Everyone picks one word from their envelope as their <strong>hidden word</strong>. The other 4 envelope words are just yours to know about: you can be sure they aren't anyone's hidden word.</li>
</ul>
<h3>A turn</h3>
<ul>
<li>Players take turns as the <strong>clue-giver</strong>. A turn has up to <strong>3 stages</strong>.</li>
<li>Each stage begins with the clue-giver giving <strong>one clue</strong> about their hidden word. The Judge scores the clue, and only clues that score <strong>95% or higher</strong> are accepted. Clues stack: by stage 3 the hidden word fits all 3 clues.</li>
<li>Then every other player either <strong>guesses</strong> one word on the board or <strong>holds</strong>. Everyone decides secretly, and all choices are revealed together.</li>
<li><strong>Someone guesses right:</strong> each correct guesser scores <strong>+1</strong> and the turn ends at once.</li>
<li><strong>Nobody guesses right:</strong> the clue-giver scores <strong>+1</strong> and the next stage begins with a new clue. After stage 3 the turn ends anyway.</li>
<li>When a turn ends, the hidden word is revealed.</li>
</ul>
<h3>Rounds and scoring</h3>
<ul>
<li>Round 1: every player gives clues once. Round 2 uses a fresh board and fresh envelopes, and every point counts <strong>double</strong>.</li>
<li>After round 2, the highest score wins (a tie for first still counts as a win for you). The lowest score is sent to the Exile zone.</li>
</ul>
<h3>House rules</h3>
<ul>
<li><strong>The Judge:</strong> the show used an AI to score free-text clues. Here, every word has a fixed list of association tags (colour, shape, where it's found, what it does…). The Judge accepts exactly those tags, so as the clue-giver you choose from your word's tag list. Each option shows how many board words would still fit.</li>
<li><strong>Auto-filtering:</strong> the board dims words that don't fit every clue so far, and words that were already revealed or guessed wrong this turn.</li>
<li><strong>One shot per turn:</strong> a wrong guess locks you out for the rest of that turn, and the wrong word is crossed out for everyone. That's why holding can be the smart play. If every guesser is locked out, the clue-giver also scores the stages that are left.</li>
<li><strong>Turn order:</strong> random in round 1. In round 2 the lowest score goes first.</li>
<li>5 players, 25 words, and the hold option are house rules.</li>
</ul>
<h3>Controls</h3>
<ul>
<li>To guess, tap a lit word, then tap <strong>Guess</strong> (or press Enter). <strong>Hold</strong> (or H) passes for this stage.</li>
<li>As the clue-giver, tap a clue to give it.</li>
</ul>`;


  const app = DP.mount({ id: GAME_ID, rules: RULES });
  const HUMAN = 0;     // local play: the human is always seat 0

  let S = null;        // engine state (on a network client: the redacted view from the host)
  let gen = 0;         // incremented on restart so stale async loops stop
  let ui = null;
  let keyHandler = null;

  // ---------- Network play ----------
  let mode = 'local';  // 'local' | 'net'
  let room = null;     // DPNet room when mode === 'net'
  let seatIds = [];    // net host: DPNet player id per seat ('host' = this device, null = bot)
  let me = HUMAN;      // seat shown on this screen
  let waitMsg = '';    // net: what the table is waiting for (shown to seats not deciding)
  let gameNo = 0;      // net: bumps per game so clients can reset their screen
  let asking = false;  // net client: answering an ask right now
  let clientGame = -1; // net client: gameNo of the screen currently built
  const isNet = () => mode === 'net';
  const isHost = () => isNet() && room.role === 'host';
  const remote = (i) => isHost() && !!seatIds[i] && seatIds[i] !== 'host';

  const P = () => S.players;
  // Name used in log lines and results. Local play calls the human "You"; net logs go to everyone, so real names.
  const nameOf = (i) => (!isNet() && i === me ? 'You' : S.players[i].name);
  // Name shown on this screen's board and score strip.
  const uiName = (i) => (isNet() && i === me ? S.players[i].name + ' (you)' : nameOf(i));
  const youAre = (i) => (!isNet() && i === me ? ' are' : ' is');
  const colorOf = (i) => DP.COLORS[i % DP.COLORS.length];
  const W = (word) => E.BY_WORD[word];
  const label = (word) => W(word).emoji + ' ' + word;

  function setKeys(fn) {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = fn;
    if (fn) document.addEventListener('keydown', fn);
  }

  // ---------- Layout ----------
  function buildLayout() {
    DP.clear(app.main);
    ui = {};
    ui.status = h('div', { class: 'dp-status' });
    ui.scores = h('div', { class: 'hw-scores' });
    ui.clues = h('div', { class: 'dp-card hw-clues' });
    ui.board = h('div', { class: 'hw-board' });
    ui.actions = h('div', { class: 'hw-actions dp-stack' });
    const logWrap = h('div');
    ui.log = DP.log(logWrap);
    if (isHost()) { const add = ui.log.add; ui.log.add = (m) => { add(m); room.push('*', 'log', String(m)); }; }
    app.main.appendChild(h('div', { class: 'dp-stack hw-wrap' },
      ui.status, ui.scores, ui.clues, ui.actions, ui.board, logWrap));
  }

  function renderStatus() {
    DP.clear(ui.status);
    const t = S.turn;
    ui.status.appendChild(h('span', { class: 'dp-pill accent' }, 'Round ' + S.round + '/' + E.ROUNDS + (S.round > 1 ? ' · ×2' : '')));
    if (t) {
      ui.status.appendChild(h('span', { class: 'dp-pill' }, '🎤 ' + uiName(t.giver)));
      ui.status.appendChild(h('span', { class: 'dp-pill' }, 'Stage ' + t.stage + '/' + E.STAGES));
    } else {
      ui.status.appendChild(h('span', { class: 'dp-pill' }, 'Choosing hidden words'));
    }
    ui.status.appendChild(h('span', { class: 'dp-pill good' }, 'You: ' + S.players[me].score));
  }

  function renderScores() {
    DP.clear(ui.scores);
    const t = S.turn;
    S.players.forEach((p, i) => {
      const cls = ['hw-score'];
      if (t && t.giver === i) cls.push('giver');
      if (t && t.out.indexOf(i) >= 0) cls.push('out');
      if (i === me) cls.push('me');
      ui.scores.appendChild(h('div', { class: cls.join(' '), style: { borderColor: colorOf(i) } },
        h('span', { class: 'hw-dot', style: { background: colorOf(i) } }),
        h('span', { class: 'hw-sname' }, uiName(i)),
        h('strong', null, String(p.score)),
        t && t.giver === i ? h('span', { class: 'hw-tag' }, '🎤') : null,
        t && t.out.indexOf(i) >= 0 ? h('span', { class: 'hw-tag', title: 'Locked out this turn' }, '🔒') : null));
    });
  }

  function renderClues() {
    DP.clear(ui.clues);
    const t = S.turn;
    if (!t) {
      ui.clues.appendChild(h('div', { class: 'dp-muted dp-small' }, 'Clues appear here once a turn starts.'));
      return;
    }
    const secret = S.players[t.giver].secret;
    const head = h('div', { class: 'hw-head' }, (t.giver === me ? 'Your' : uiName(t.giver) + "'s") + ' hidden word: ',
      (t.done || t.giver === me) && secret ? h('strong', null, label(secret)) : h('strong', null, '❓'));
    ui.clues.appendChild(head);
    const row = h('div', { class: 'hw-cluerow' });
    for (let i = 0; i < E.STAGES; i++) {
      const c = t.clues[i];
      row.appendChild(c ? h('span', { class: 'hw-clue' }, c) : h('span', { class: 'hw-clue empty' }, 'clue ' + (i + 1)));
    }
    ui.clues.appendChild(row);
  }

  /**
   * Board. opts: { selectable: Set of words, selected, onPick }
   */
  function renderBoard(opts) {
    opts = opts || {};
    DP.clear(ui.board);
    const t = S.turn;
    const mine = S.players[me];
    const answer = t && t.done ? S.players[t.giver].secret : null;
    const fits = t ? new Set(E.publicCandidates(S)) : null;
    S.bank.forEach((word) => {
      const cls = ['hw-word'];
      let note = null;
      const revealedIdx = S.revealed.indexOf(word) >= 0 ? S.players.findIndex((p) => p.secret === word) : -1;
      if (mine.secret && word === mine.secret) { cls.push('mine-secret'); note = '🔑 yours'; }
      else if (mine.envelope.indexOf(word) >= 0) { cls.push('mine'); note = '✉️ yours'; }
      if (revealedIdx >= 0 && revealedIdx !== me) { cls.push('revealed'); note = uiName(revealedIdx); }
      if (t && t.wrong.indexOf(word) >= 0) cls.push('wrong');
      if (answer && word === answer) cls.push('answer');
      if (fits && !fits.has(word) && !(answer && word === answer)) cls.push('dim');
      const selectable = opts.selectable && opts.selectable.has(word);
      if (selectable) cls.push('pick');
      if (opts.selected === word) cls.push('sel');
      const el = h(selectable ? 'button' : 'div', {
        class: cls.join(' '),
        type: selectable ? 'button' : null,
        'aria-pressed': selectable ? String(opts.selected === word) : null,
        onclick: selectable ? () => opts.onPick(word) : null,
        style: revealedIdx >= 0 && revealedIdx !== me ? { borderColor: colorOf(revealedIdx) } : null,
      },
      h('span', { class: 'hw-emoji', 'aria-hidden': 'true' }, W(word).emoji),
      h('span', { class: 'hw-wtext' }, word),
      note ? h('span', { class: 'hw-note' }, note) : null);
      ui.board.appendChild(el);
    });
  }

  function renderAll(boardOpts) {
    renderStatus();
    renderScores();
    renderClues();
    renderBoard(boardOpts);
    sync();
  }

  /** Shows a "waiting" card in the action area (and, on the net host, tells remote seats what is happening). */
  function showWait(text) {
    DP.clear(ui.actions);
    ui.actions.appendChild(h('div', { class: 'dp-card dp-muted hw-wait' }, text));
  }
  function setWait(text) {
    waitMsg = text;
    showWait(text);
    sync();
  }

  // ---------- Network: host side ----------
  /** Everything seat i may see: own envelope and secret, revealed secrets, public board state. No RNG, no bot traits. */
  function viewFor(i) {
    const t = S.turn;
    const players = S.players.map((p, j) => ({
      name: p.name,
      score: p.score,
      envelope: j === i ? p.envelope.slice() : [],
      secret: p.secret && (j === i || S.revealed.indexOf(p.secret) >= 0) ? p.secret : null,
    }));
    const turn = t ? {
      giver: t.giver, stage: t.stage, clues: t.clues.slice(), wrong: t.wrong.slice(), out: t.out.slice(), done: t.done,
    } : null;
    return {
      s: { players, round: S.round, order: S.order.slice(), turnIdx: S.turnIdx, bank: S.bank.slice(), revealed: S.revealed.slice(), turn, over: S.over },
      me: i, msg: waitMsg, game: gameNo,
    };
  }
  function sync() {
    if (!isHost() || !S) return;
    seatIds.forEach((id, i) => { if (remote(i)) room.push(id, 'view', viewFor(i)); });
  }
  function ask(i, kind, fallback, valid) {
    return Promise.resolve(room.ask(seatIds[i], kind, viewFor(i), { fallback }))
      .then((v) => (valid(v) ? v : fallback()));
  }

  // ---------- Human input ----------
  function chooseSecretUI() {
    return new Promise((resolve) => {
      const mine = S.players[me];
      let sel = null;
      const draw = () => {
        DP.clear(ui.actions);
        const list = h('div', { class: 'hw-envelope' });
        mine.envelope.forEach((w) => {
          list.appendChild(h('button', {
            class: 'dp-btn hw-envbtn' + (sel === w ? ' primary' : ''), type: 'button',
            onclick: () => { sel = w; draw(); },
          }, h('span', { class: 'hw-envword' }, label(w)), h('span', { class: 'hw-envtags' }, W(w).tags.join(' · '))));
        });
        ui.actions.appendChild(h('div', { class: 'dp-card dp-stack' },
          h('div', { class: 'hw-head' }, '✉️ Your envelope: pick your hidden word'),
          h('div', { class: 'dp-small dp-muted' }, 'The tags under each word are the clues the Judge will accept. Words that share tags with many board words are easier to hide.'),
          list,
          h('button', { class: 'dp-btn primary block', type: 'button', disabled: !sel, onclick: () => { setKeys(null); resolve(sel); } },
            sel ? 'Hide "' + sel + '"' : 'Pick a word')));
      };
      draw();
      setKeys((e) => {
        if (e.target && e.target.tagName === 'BUTTON' && e.key === 'Enter') return;
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= mine.envelope.length) { sel = mine.envelope[n - 1]; draw(); }
        else if (e.key === 'Enter' && sel) { setKeys(null); resolve(sel); }
      });
    });
  }

  function chooseClueUI() {
    return new Promise((resolve) => {
      const opts = E.clueOptions(S).sort((a, b) => b.count - a.count);
      DP.clear(ui.actions);
      const grid = h('div', { class: 'hw-cluebtns' });
      opts.forEach((o) => {
        grid.appendChild(h('button', {
          class: 'dp-btn hw-cluebtn', type: 'button',
          onclick: () => { DP.clear(ui.actions); resolve(o.tag); },
        }, h('strong', null, o.tag), h('small', null, o.count + ' fit · ' + o.judge + '%')));
      });
      ui.actions.appendChild(h('div', { class: 'dp-card dp-stack' },
        h('div', { class: 'hw-head' }, 'Stage ' + S.turn.stage + ': give a clue for ' + label(S.players[me].secret)),
        h('div', { class: 'dp-small dp-muted' }, '"N fit" = board words still matching every clue (including yours). More fits = harder to guess. You score +' + E.multiplier(S) + ' if nobody gets it this stage.'),
        grid));
    });
  }

  function guessUI() {
    return new Promise((resolve) => {
      const cands = E.candidatesFor(S, me);
      const selectable = new Set(cands);
      let sel = null;
      const finish = (v) => { setKeys(null); DP.clear(ui.actions); renderBoard(); resolve(v); };
      const draw = () => {
        renderBoard({ selectable, selected: sel, onPick: (w) => { sel = w; draw(); } });
        DP.clear(ui.actions);
        const last = S.turn.stage >= E.STAGES;
        ui.actions.appendChild(h('div', { class: 'dp-card dp-stack' },
          h('div', { class: 'hw-head' }, 'Your call: ' + cands.length + ' word' + (cands.length === 1 ? '' : 's') + ' could be it'),
          h('div', { class: 'dp-small dp-muted' }, last ? 'Last stage: holding now gives up this turn.' : 'A wrong guess locks you out for the rest of this turn. Holding is safe, but someone else may get it first.'),
          h('div', { class: 'dp-row hw-btnrow' },
            h('button', { class: 'dp-btn', type: 'button', onclick: () => finish(null) }, 'Hold'),
            h('button', { class: 'dp-btn primary', type: 'button', disabled: !sel, onclick: () => finish(sel) }, sel ? 'Guess "' + sel + '"' : 'Tap a word'))));
      };
      draw();
      setKeys((e) => {
        if (e.target && e.target.tagName === 'BUTTON' && e.key === 'Enter') return;
        if (e.key === 'Enter' && sel) finish(sel);
        else if (e.key === 'h' || e.key === 'H') finish(null);
      });
    });
  }

  // ---------- Game flow ----------
  function start() {
    mode = 'local';
    me = HUMAN;
    gen++;
    setKeys(null);
    const names = ['You'].concat(DP.botNames(E.NUM_PLAYERS - 1));
    S = E.createGame({ names, humanIndex: HUMAN });
    buildLayout();
    run(gen);
  }

  /** Net host: seat 0 is the host, then clients in join order, then bots. */
  function newNetGame() {
    mode = 'net';
    me = 0;
    gen++;
    gameNo++;
    waitMsg = '';
    setKeys(null);
    const humans = room.players.slice(0, E.NUM_PLAYERS);
    const bots = DP.botNames(E.NUM_PLAYERS - humans.length);
    seatIds = [];
    const names = [];
    for (let i = 0; i < E.NUM_PLAYERS; i++) {
      if (i < humans.length) { seatIds.push(humans[i].id); names.push(humans[i].name); }
      else { seatIds.push(null); names.push(bots[i - humans.length]); }
    }
    S = E.createGame({ names, humanIndex: HUMAN });
    S.players.forEach((p, i) => { p.isHuman = !!seatIds[i]; });
    buildLayout();
    run(gen);
  }

  const alive = (g) => g === gen;

  /** Every seat picks its hidden word at the same time. */
  async function chooseSecrets(g) {
    const wrapUp = (w) => { if (isNet()) { E.chooseSecret(S, me, w); setWait('Waiting for everyone to hide their word…'); } return w; };
    const tasks = S.players.map((p, i) => {
      if (remote(i)) {
        const bot = () => E.botChooseSecret(S, i);
        return ask(i, 'secret', bot, (w) => typeof w === 'string' && S.players[i].envelope.indexOf(w) >= 0);
      }
      if (i === me) return chooseSecretUI().then(wrapUp);
      return null; // bots pick after the humans
    });
    const picked = await Promise.all(tasks);
    if (!alive(g)) return null;
    picked.forEach((w, i) => { if (w) E.chooseSecret(S, i, w); });
    return picked[me];
  }

  async function run(g) {
    for (let r = 1; r <= E.ROUNDS; r++) {
      E.startRound(S);
      waitMsg = 'Everyone is choosing a hidden word…';
      ui.log.add('— Round ' + S.round + (S.round > 1 ? ' (double points)' : '') + ': a new board of ' + E.BANK + ' words is dealt. —');
      renderAll();
      if (r > 1) {
        if (isNet()) { DP.toast('Round 2: double points!'); room.push('*', 'toast', 'Round 2: double points! Fresh board, fresh envelopes.'); }
        else await DP.modal({ title: 'Round 2: double points', html: '<p>Fresh board, fresh envelopes. Every point now counts ×2. Lowest score goes first.</p>' });
        if (!alive(g)) return;
      }
      const secret = await chooseSecrets(g);
      if (!alive(g)) return;
      S.players.forEach((p, i) => { if (!p.secret) E.botChooseSecret(S, i); });
      if (isNet()) ui.log.add('Everyone has hidden a word in secret.');
      else ui.log.add('You hide ' + label(secret) + '. The bots pick their words in secret.');
      DP.clear(ui.actions);
      ui.log.add('Turn order: ' + S.order.map(nameOf).join(' → '));
      while (E.nextTurn(S)) {
        await playTurn(g);
        if (!alive(g)) return;
      }
      E.roundFinished(S);
      renderAll();
      ui.log.add('Round ' + r + ' over. Scores: ' + S.players.map((p, i) => nameOf(i) + ' ' + p.score).join(', '));
      await DP.sleep(700);
      if (!alive(g)) return;
    }
    finish();
  }

  async function playTurn(g) {
    const t = S.turn;
    const giver = t.giver;
    const mult = E.multiplier(S);
    waitMsg = nameOf(giver) + ' is about to give a clue…';
    renderAll();
    ui.log.add('🎤 ' + nameOf(giver) + youAre(giver) + ' giving clues.');
    await DP.sleep(600);
    while (!t.done) {
      if (!alive(g)) return;
      // Clue
      let tag;
      if (giver === me) {
        waitMsg = nameOf(giver) + ' is thinking of a clue…';
        sync();
        tag = await chooseClueUI();
        if (!alive(g)) return;
      } else if (remote(giver)) {
        setWait(nameOf(giver) + ' is thinking of a clue…');
        tag = await ask(giver, 'clue', () => E.botPickClue(S), (v) => E.clueOptions(S).some((o) => o.tag === v));
        if (!alive(g)) return;
      } else {
        setWait(nameOf(giver) + ' is thinking of a clue…');
        await DP.sleep(900);
        if (!alive(g)) return;
        tag = E.botPickClue(S);
      }
      const score = E.giveClue(S, tag);
      waitMsg = 'Stage ' + t.stage + ': the others are guessing…';
      ui.log.add('Stage ' + t.stage + ' clue: "' + tag + '" (Judge ' + score + '% ✓). ' + E.publicCandidates(S).length + ' board words fit.');
      renderAll();
      await DP.sleep(500);
      if (!alive(g)) return;

      // Guesses: every guesser decides in secret at the same time; all are revealed together.
      const guesses = {};
      const gs = E.guessers(S);
      if (isNet() && gs.indexOf(me) < 0) setWait(giver === me ? 'The others are guessing your word…' : 'You are locked out. The others are guessing…');
      const asked = gs.map((pi) => {
        if (remote(pi)) {
          return ask(pi, 'guess', () => E.botGuess(S, pi), (v) => v === null || E.candidatesFor(S, pi).indexOf(v) >= 0);
        }
        if (pi === me) return guessUI().then((v) => { if (isNet()) setWait('Waiting for the others to guess…'); return v; });
        return undefined;
      });
      const answers = await Promise.all(asked);
      if (!alive(g)) return;
      gs.forEach((pi, k) => { if (answers[k] !== undefined) guesses[pi] = answers[k]; });
      gs.forEach((pi) => { if (!(pi in guesses)) guesses[pi] = E.botGuess(S, pi); });
      setWait('Revealing choices…');
      await DP.sleep(700);
      if (!alive(g)) return;
      for (const pi of gs) {
        const gw = guesses[pi];
        ui.log.add('  ' + nameOf(pi) + ': ' + (gw === null ? 'holds' : 'guesses ' + label(gw)));
        await DP.sleep(350);
        if (!alive(g)) return;
      }
      const res = E.resolveStage(S, guesses);
      if (res.correct.length) {
        const who = res.correct.map(nameOf).join(', ');
        ui.log.add('✅ ' + who + ' guessed it: ' + label(res.secret) + '! +' + mult + ' each.');
        DP.toast(res.correct.indexOf(me) >= 0 ? 'You guessed it! +' + mult : who + ' guessed ' + nameOf(giver) + "'s word");
      } else {
        if (res.wrongWords.length) ui.log.add('❌ Wrong: ' + res.wrongWords.join(', ') + '. ' + res.wrongPlayers.map(nameOf).join(', ') + ' locked out this turn.');
        if (res.allOut) ui.log.add('🔒 Every guesser is locked out! ' + nameOf(giver) + ' banks the remaining stages: +' + res.giverPoints + '.');
        else ui.log.add('🛡️ Nobody got it. ' + nameOf(giver) + ' +' + res.giverPoints + '.');
        if (giver === me) DP.toast('Your word survived! +' + res.giverPoints);
        if (res.turnOver) ui.log.add('The hidden word was ' + label(res.secret) + '.');
      }
      waitMsg = res.turnOver ? 'Turn over.' : 'Next stage…';
      if (isNet()) showWait(waitMsg);
      renderAll();
      await DP.sleep(res.turnOver ? 1300 : 800);
    }
  }

  function finish() {
    setKeys(null);
    DP.clear(ui.actions);
    waitMsg = 'Game over.';
    renderAll();
    const st = E.standings(S);
    ui.log.add('Game over. ' + st.map((r) => nameOf(r.pi) + ' ' + r.score).join(', '));
    if (isNet()) {
      const names = S.players.map((p) => p.name);
      room.push('*', 'result', { st, names, game: gameNo });
      showWait('Game over.');
      return showResult(st, names);
    }
    showResult(st, null);
  }

  /** Result dialog for the seat on this screen. names: real names (net) or null (local: "You"). */
  function showResult(st, names) {
    const nm = (pi) => (names ? names[pi] + (pi === me ? ' (you)' : '') : nameOf(pi));
    const mine = st.find((r) => r.pi === me);
    const last = st[st.length - 1];
    const lowest = st.filter((r) => r.score === last.score);
    const win = mine.rank === 1;
    const rows = st.map((r) => '<tr><td>' + r.rank + '</td><td>' + DP.esc(nm(r.pi)) + '</td><td style="text-align:right">' + r.score + '</td></tr>').join('');
    const verb = (pi) => (!names && pi === me ? ' are' : ' is');
    const exile = lowest.length === 1 ? DP.esc(nm(lowest[0].pi)) + verb(lowest[0].pi) + ' sent to the Exile zone.'
      : 'Tied for last: ' + lowest.map((r) => DP.esc(nm(r.pi))).join(', ') + '.';
    DP.showResult({
      win,
      title: win ? (st.filter((r) => r.rank === 1).length > 1 ? 'Tied for first!' : 'You win!') : 'You finished #' + mine.rank,
      html: '<p>You scored <strong>' + mine.score + '</strong> points.</p><table class="hw-final"><tbody>' + rows + '</tbody></table><p>' + exile + '</p>',
      onAgain: names ? netAgain : start,
    });
  }
  function netAgain() {
    if (room.role === 'host') newNetGame();
    else DP.toast('Waiting for the host to start the next game…');
  }

  // ---------- Network: client side (renders the host's views, answers its asks) ----------
  function netClient() {
    mode = 'net';
    buildLayout();
    DPNet.waiting(ui.actions, 'Connected. Waiting for ' + room.hostName + ' to start…');
    const apply = (v) => {
      if (v.game !== clientGame) { clientGame = v.game; setKeys(null); asking = false; buildLayout(); }
      S = v.s; me = v.me; waitMsg = v.msg || '';
    };
    room.on('view', (v) => {
      apply(v);
      if (asking) { renderStatus(); renderScores(); renderClues(); return; } // keep the open decision on screen
      renderAll();
      showWait(waitMsg || 'Waiting for other players…');
    });
    room.on('log', (m) => { if (ui) ui.log.add(m); });
    room.on('toast', (m) => DP.toast(m));
    room.on('result', (r) => { if (r.game !== clientGame) return; setKeys(null); showWait('Game over.'); showResult(r.st, r.names); });
    room.on('cancel', () => {
      asking = false; setKeys(null);
      if (S) { renderAll(); showWait(waitMsg || 'Waiting for other players…'); }
    });
    const answer = (fn) => async (v) => {
      apply(v);
      asking = true;
      renderAll();
      const out = await fn();
      asking = false;
      showWait('Waiting for the other players…');
      return out;
    };
    room.onAsk('secret', answer(chooseSecretUI));
    room.onAsk('clue', answer(chooseClueUI));
    room.onAsk('guess', answer(guessUI));
  }

  (async () => {
    const r = await DPNet.setup({ id: GAME_ID, min: 2, max: E.NUM_PLAYERS });
    if (!r) return start();
    room = r;
    if (room.role === 'host') newNetGame(); else netClient();
  })();
})();
