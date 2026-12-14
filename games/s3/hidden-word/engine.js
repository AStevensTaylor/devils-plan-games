/*
 * Hidden Word — pure game logic + bot AI (no DOM).
 * Works in the browser (window.HiddenWordEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  // ---------- Word data ----------
  // word | emoji | association tags (the Judge accepts a clue only if it is one of these tags)
  const RAW = `
apple|🍎|food plant red green round sweet small kitchen
banana|🍌|food plant yellow sweet soft kitchen
lemon|🍋|food plant yellow round small kitchen
strawberry|🍓|food plant red sweet small soft
tomato|🍅|food plant red round soft kitchen
pumpkin|🎃|food plant orange round big night
carrot|🥕|food plant orange small kitchen
orange|🍊|food plant orange round sweet small
cake|🎂|food sweet soft kitchen white round
ice cream|🍦|food sweet cold soft white small
chocolate|🍫|food sweet black small
coffee|☕|food hot black kitchen liquid night
tea|🍵|hot liquid kitchen green
milk|🥛|food white liquid cold kitchen
pizza|🍕|food hot round kitchen
soup|🍲|food hot liquid kitchen
egg|🥚|food white round small kitchen
cheese|🧀|food yellow kitchen soft
honey|🍯|food sweet yellow liquid
cat|🐈|animal small soft legs night black house
dog|🐕|animal legs house fast loud soft
lion|🦁|animal yellow big loud legs sharp
tiger|🐅|animal orange big legs fast sharp
elephant|🐘|animal big legs loud
penguin|🐧|animal black white cold water legs
shark|🦈|animal water sharp fast big blue
whale|🐋|animal water big blue loud
owl|🦉|animal wings night sky
eagle|🦅|animal wings sky fast sharp
duck|🦆|animal wings water yellow legs
frog|🐸|animal green water small legs
bee|🐝|animal wings yellow black small sweet loud
butterfly|🦋|animal wings small sky
snake|🐍|animal green fast sharp
spider|🕷️|animal legs small black night
horse|🐎|animal legs fast big
chicken|🐔|animal wings white food legs
crab|🦀|animal water red sharp legs
giraffe|🦒|animal tall yellow legs big
bicycle|🚲|wheels metal sport fast outdoors
car|🚗|wheels metal fast machine loud
train|🚆|wheels metal fast loud machine big
airplane|✈️|wings sky metal fast loud machine big
rocket|🚀|sky metal fast hot machine loud
boat|⛵|water wood big outdoors
umbrella|☂️|water black outdoors clothing
piano|🎹|music wood black white big loud house
guitar|🎸|music wood loud
drum|🥁|music loud round wood
violin|🎻|music wood small
trumpet|🎺|music metal loud yellow
clock|🕰️|round house metal machine
candle|🕯️|light hot small white night house
lamp|💡|light house glass machine
moon|🌙|sky night round white light
sun|☀️|sky hot yellow round big light
star|⭐|sky night light small yellow
snowman|⛄|white cold round outdoors toy
snow|❄️|white cold soft sky outdoors
ice|🧊|cold water white glass
fire|🔥|hot red light
volcano|🌋|hot red big outdoors tall
tree|🌳|plant green wood tall outdoors big
rose|🌹|plant red sharp sweet
cactus|🌵|plant green sharp hot
grass|🌱|plant green outdoors soft sport
mushroom|🍄|plant food small round white red
knife|🔪|sharp metal kitchen
scissors|✂️|sharp metal small paper
pencil|✏️|wood paper sharp small yellow
book|📖|paper house small
newspaper|📰|paper black white
kite|🪁|sky toy paper wings outdoors
balloon|🎈|toy round sky red light
ball|⚽|toy round sport white black
teddy bear|🧸|toy soft small house
robot|🤖|metal machine toy
skateboard|🛹|wheels wood sport toy fast
hat|🎩|clothing black small
sock|🧦|clothing soft small white
glove|🧤|clothing soft cold sport
scarf|🧣|clothing soft cold red
sunglasses|🕶️|clothing black glass hot
mirror|🪞|glass house light
window|🪟|glass house light
bottle|🍾|glass liquid green
castle|🏰|big tall house
tower|🗼|tall big metal
ladder|🪜|tall wood metal
mountain|⛰️|big tall outdoors cold
river|🏞️|water blue outdoors liquid
ocean|🌊|water blue big liquid
cloud|☁️|sky white soft
rainbow|🌈|sky red yellow blue green
television|📺|machine house loud black
phone|📱|machine small black glass loud
`;

  const WORDS = RAW.trim().split('\n').map((line) => {
    const [word, emoji, tags] = line.split('|');
    return { word: word.trim(), emoji: emoji.trim(), tags: tags.trim().split(/\s+/) };
  });
  const BY_WORD = {};
  WORDS.forEach((w) => { BY_WORD[w.word] = w; });
  const TAG_SET = new Set();
  WORDS.forEach((w) => w.tags.forEach((t) => TAG_SET.add(t)));
  const TAGS = Array.from(TAG_SET).sort();

  const NUM_PLAYERS = 5;
  const ENVELOPE = 5;
  const BANK = NUM_PLAYERS * ENVELOPE; // 25 words on the board each round
  const STAGES = 3;
  const ROUNDS = 2;

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const hasTag = (word, tag) => BY_WORD[word].tags.indexOf(tag) >= 0;
  const hasAll = (word, tags) => tags.every((t) => hasTag(word, t));

  /** Deterministic fake "Judge relevance" score for a valid clue (95–99%). */
  function judgeScore(word, tag) {
    let x = 7;
    const s = word + '#' + tag;
    for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) % 1000003;
    return 95 + (x % 5);
  }

  // ---------- Game state ----------
  /**
   * createGame({ names: [humanName, bot1..bot4], humanIndex: 0, rng })
   */
  function createGame(opts) {
    const rng = opts.rng || Math.random;
    const names = opts.names;
    if (!names || names.length !== NUM_PLAYERS) throw new Error('need ' + NUM_PLAYERS + ' names');
    const humanIndex = opts.humanIndex == null ? 0 : opts.humanIndex;
    const st = {
      rng,
      players: names.map((n, i) => ({ name: n, isHuman: i === humanIndex, score: 0, envelope: [], secret: null, aggr: rng() })),
      round: 0,
      order: [],
      turnIdx: -1,
      bank: [],
      usedWords: [],
      revealed: [],    // words revealed as hidden words earlier this round
      turn: null,
      over: false,
      history: [],     // scoring events, for auditing
    };
    return st;
  }

  /** Begin the next round: deal a fresh board and envelopes. Secrets must then be chosen. */
  function startRound(st) {
    st.round++;
    const pool = WORDS.map((w) => w.word).filter((w) => st.usedWords.indexOf(w) < 0);
    const pick = shuffle(pool, st.rng).slice(0, BANK);
    st.usedWords = st.usedWords.concat(pick);
    st.bank = shuffle(pick, st.rng);
    st.players.forEach((p, i) => {
      p.envelope = pick.slice(i * ENVELOPE, (i + 1) * ENVELOPE);
      p.secret = null;
    });
    st.revealed = [];
    // Turn order: round 1 random; round 2 lowest score first (catch-up).
    if (st.round === 1) st.order = shuffle(st.players.map((_, i) => i), st.rng);
    else st.order = st.players.map((_, i) => i).sort((a, b) => st.players[a].score - st.players[b].score || st.order.indexOf(a) - st.order.indexOf(b));
    st.turnIdx = -1;
    st.turn = null;
  }

  function chooseSecret(st, pi, word) {
    const p = st.players[pi];
    if (p.envelope.indexOf(word) < 0) throw new Error('word not in envelope');
    p.secret = word;
  }

  /** How "hideable" a word is: how many other board words share each of its best tags. */
  function hideability(st, word, exclude) {
    const others = st.bank.filter((w) => w !== word && (!exclude || exclude.indexOf(w) < 0));
    const counts = BY_WORD[word].tags.map((t) => others.filter((w) => hasTag(w, t)).length).sort((a, b) => b - a);
    // Value deep ambiguity: best tag count plus pairs that stay ambiguous.
    let pairBest = 0;
    const tags = BY_WORD[word].tags;
    for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) {
      const c = others.filter((w) => hasTag(w, tags[i]) && hasTag(w, tags[j])).length;
      if (c > pairBest) pairBest = c;
    }
    return (counts[0] || 0) + (counts[1] || 0) * 0.5 + pairBest * 1.5 + tags.length * 0.2;
  }

  function botChooseSecret(st, pi) {
    const p = st.players[pi];
    const scored = p.envelope.map((w) => ({ w, s: hideability(st, w) + st.rng() * 2 }));
    scored.sort((a, b) => b.s - a.s);
    chooseSecret(st, pi, scored[0].w);
    return scored[0].w;
  }

  /** Advance to the next player's turn. Returns false if the round is finished. */
  function nextTurn(st) {
    if (st.players.some((p) => !p.secret)) throw new Error('secrets not chosen');
    st.turnIdx++;
    if (st.turnIdx >= st.order.length) { st.turn = null; return false; }
    st.turn = { giver: st.order[st.turnIdx], stage: 1, clues: [], wrong: [], out: [], done: false, result: null };
    return true;
  }

  function multiplier(st) { return st.round; }

  /** Words anyone could still consider: on board, not already revealed, not wrongly guessed this turn, matching all clues. */
  function publicCandidates(st, extraTag) {
    const t = st.turn;
    const clues = extraTag ? t.clues.concat([extraTag]) : t.clues;
    return st.bank.filter((w) => st.revealed.indexOf(w) < 0 && t.wrong.indexOf(w) < 0 && hasAll(w, clues));
  }

  /** Candidate words for guesser pi: public candidates minus the guesser's own envelope. */
  function candidatesFor(st, pi) {
    const env = st.players[pi].envelope;
    return publicCandidates(st).filter((w) => env.indexOf(w) < 0);
  }

  /** Clue options for the current clue-giver: unused tags of their word, with the resulting public candidate count. */
  function clueOptions(st) {
    const t = st.turn;
    const secret = st.players[t.giver].secret;
    return BY_WORD[secret].tags.filter((tag) => t.clues.indexOf(tag) < 0).map((tag) => ({
      tag, count: publicCandidates(st, tag).length, judge: judgeScore(secret, tag),
    }));
  }

  function giveClue(st, tag) {
    const t = st.turn;
    if (!t || t.done) throw new Error('no active turn');
    if (t.clues.length >= t.stage) throw new Error('clue already given this stage');
    const secret = st.players[t.giver].secret;
    if (!hasTag(secret, tag)) throw new Error('Judge rejects clue');
    if (t.clues.indexOf(tag) >= 0) throw new Error('clue already used');
    t.clues.push(tag);
    return judgeScore(secret, tag);
  }

  function botPickClue(st) {
    const opts = clueOptions(st);
    if (!opts.length) return null;
    // Maximise remaining ambiguity, with a little noise so bots aren't perfectly predictable.
    const scored = opts.map((o) => ({ tag: o.tag, s: o.count + st.rng() * 1.5 }));
    scored.sort((a, b) => b.s - a.s);
    return scored[0].tag;
  }

  /** Bot guess or hold (null). One shot per turn, so hold unless the odds are decent or it's the last stage. */
  function botGuess(st, pi) {
    const c = candidatesFor(st, pi);
    if (!c.length) return null;
    const p = 1 / c.length;
    const stage = st.turn.stage;
    const base = stage >= STAGES ? 0 : stage === 1 ? 0.5 : 0.3;
    const need = base - st.players[pi].aggr * 0.15 - (st.rng() < 0.15 ? 0.1 : 0);
    if (p + 1e-9 < need) return null;
    return c[Math.floor(st.rng() * c.length)];
  }

  /** Players who may still guess this turn (not the clue-giver, not locked out). */
  function guessers(st) {
    return st.players.map((_, i) => i).filter((i) => i !== st.turn.giver && st.turn.out.indexOf(i) < 0);
  }

  /**
   * Resolve one stage. guesses: { playerIndex: word | null (hold) }.
   * Returns { correct: [pi], wrongWords: [word], giverPoints, guesserPoints, turnOver, secret }.
   */
  function resolveStage(st, guesses) {
    const t = st.turn;
    if (!t || t.done) throw new Error('no active turn');
    if (t.clues.length !== t.stage) throw new Error('no clue this stage');
    const secret = st.players[t.giver].secret;
    const mult = multiplier(st);
    const correct = [];
    const wrongWords = [];
    const wrongPlayers = [];
    guessers(st).forEach((pi) => {
      const g = guesses[pi];
      if (g === undefined) throw new Error('missing guess for ' + pi);
      if (g === null) return; // hold
      if (candidatesFor(st, pi).indexOf(g) < 0) throw new Error('illegal guess ' + g + ' by ' + pi);
      if (g === secret) correct.push(pi);
      else { wrongPlayers.push(pi); if (wrongWords.indexOf(g) < 0) wrongWords.push(g); }
    });
    const res = { stage: t.stage, correct, wrongWords, wrongPlayers, giverPoints: 0, guesserPoints: 0, turnOver: false, secret, guesses: Object.assign({}, guesses) };
    if (correct.length) {
      correct.forEach((pi) => { st.players[pi].score += mult; st.history.push({ pi, pts: mult }); });
      res.guesserPoints = mult;
      res.turnOver = true;
    } else {
      wrongWords.forEach((w) => t.wrong.push(w));
      wrongPlayers.forEach((pi) => t.out.push(pi));
      // Clue-giver survives this stage. If every guesser is now locked out, they also bank the remaining stages.
      const allOut = guessers(st).length === 0;
      const stagesWon = allOut ? STAGES - t.stage + 1 : 1;
      res.allOut = allOut;
      res.giverPoints = mult * stagesWon;
      st.players[t.giver].score += res.giverPoints;
      st.history.push({ pi: t.giver, pts: res.giverPoints });
      if (t.stage >= STAGES || allOut) res.turnOver = true;
      else t.stage++;
    }
    if (res.turnOver) {
      t.done = true;
      t.result = res;
      st.revealed.push(secret);
    }
    return res;
  }

  /** Call after a round's turns are all done. Returns true if the game is over. */
  function roundFinished(st) {
    if (st.round >= ROUNDS) { st.over = true; return true; }
    return false;
  }

  /** Final standings: [{pi, name, score, rank}] sorted best first (ties share rank). */
  function standings(st) {
    const arr = st.players.map((p, pi) => ({ pi, name: p.name, score: p.score, isHuman: p.isHuman }));
    arr.sort((a, b) => b.score - a.score);
    arr.forEach((r, i) => { r.rank = i > 0 && arr[i - 1].score === r.score ? arr[i - 1].rank : i + 1; });
    return arr;
  }

  const api = {
    WORDS, BY_WORD, TAGS, NUM_PLAYERS, ENVELOPE, BANK, STAGES, ROUNDS,
    hasTag, hasAll, judgeScore, shuffle,
    createGame, startRound, chooseSecret, botChooseSecret, hideability, nextTurn, multiplier,
    publicCandidates, candidatesFor, clueOptions, giveClue, botPickClue, botGuess, guessers,
    resolveStage, roundFinished, standings,
  };
  if (typeof window !== 'undefined') window.HiddenWordEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
