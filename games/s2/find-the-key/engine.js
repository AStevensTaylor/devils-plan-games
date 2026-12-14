/* Find the Key — pure game logic (no DOM). Works in browser (window.FindKeyEngine) and Node (module.exports). */
(function () {
  'use strict';

  // Picture bricks. names[0] is the main English name; every name listed is accepted.
  // A brick matches a letter if ANY of its names starts with that letter.
  const BRICKS = [
    ['🍎', 'apple'], ['⚓', 'anchor'], ['🐜', 'ant'], ['🥑', 'avocado'],
    ['🍌', 'banana'], ['🔔', 'bell'], ['🐝', 'bee'], ['🍞', 'bread'], ['🦋', 'butterfly'], ['🥦', 'broccoli'],
    ['🥕', 'carrot'], ['🧀', 'cheese'], ['🦀', 'crab'], ['🕯️', 'candle'], ['🌵', 'cactus'], ['🐱', 'cat', 'kitten'],
    ['🐕', 'dog'], ['🐬', 'dolphin'], ['🎲', 'dice', 'die'], ['🦆', 'duck'], ['🚪', 'door'], ['🥁', 'drum'],
    ['🥚', 'egg'], ['🐘', 'elephant'], ['👂', 'ear'], ['🦅', 'eagle'],
    ['🐟', 'fish'], ['🔥', 'fire', 'flame'], ['🐸', 'frog'], ['🦊', 'fox'],
    ['🍇', 'grapes'], ['👻', 'ghost'], ['🎸', 'guitar'], ['🦒', 'giraffe'], ['🎁', 'gift', 'present'],
    ['🏠', 'house', 'home'], ['🐎', 'horse'], ['🔨', 'hammer'], ['🎩', 'hat', 'top hat'], ['❤️', 'heart'],
    ['🧊', 'ice', 'ice cube', 'cube'], ['🍦', 'ice cream', 'cone'], ['🏝️', 'island'],
    ['👖', 'jeans', 'pants', 'trousers'], ['🎃', 'jack-o-lantern', 'pumpkin'], ['🧃', 'juice box', 'juice'],
    ['🔑', 'key'], ['🦘', 'kangaroo'], ['🐨', 'koala'], ['🥝', 'kiwi'], ['👑', 'crown', 'king'],
    ['🍋', 'lemon'], ['🦁', 'lion'], ['🔒', 'lock', 'padlock'], ['🍭', 'lollipop', 'candy'], ['🍁', 'leaf', 'maple leaf'],
    ['🌙', 'moon'], ['🐭', 'mouse'], ['🍄', 'mushroom'], ['🐒', 'monkey'], ['🧲', 'magnet'],
    ['👃', 'nose'], ['🥜', 'nut', 'peanut'], ['📰', 'newspaper', 'paper'],
    ['🐙', 'octopus'], ['🦉', 'owl'], ['🍊', 'orange'], ['🧅', 'onion'],
    ['🐷', 'pig'], ['🍕', 'pizza'], ['🐧', 'penguin'], ['🍐', 'pear'], ['✏️', 'pencil'], ['🍍', 'pineapple'],
    ['🐇', 'rabbit', 'bunny'], ['🚀', 'rocket'], ['🌹', 'rose', 'flower'], ['🌈', 'rainbow'], ['💍', 'ring'],
    ['🐍', 'snake'], ['☀️', 'sun'], ['⭐', 'star'], ['🐌', 'snail'], ['🧦', 'sock'], ['🍓', 'strawberry'],
    ['🌳', 'tree'], ['🐅', 'tiger'], ['🍅', 'tomato'], ['🐢', 'turtle', 'tortoise'], ['🚆', 'train'], ['⛺', 'tent'],
    ['☂️', 'umbrella'], ['🦄', 'unicorn'],
    ['🎻', 'violin', 'fiddle'], ['🌋', 'volcano', 'mountain'],
    ['🐋', 'whale'], ['🍉', 'watermelon'], ['🐺', 'wolf'], ['⌚', 'watch', 'wristwatch'],
    ['🧶', 'yarn', 'wool'], ['🪀', 'yo-yo'],
    ['🦓', 'zebra'], ['🧟', 'zombie'],
  ].map(([emoji, ...names]) => ({ emoji, names }));

  // Hidden phrases with riddles. Only letters A-Z (no Q/X) and spaces.
  const PHRASES = [
    { text: 'FIND THE KEY', riddle: 'The safe will not open until you do this.' },
    { text: 'OPEN THE SAFE', riddle: 'What you came down here to do.' },
    { text: 'DRAIN THE WELL', riddle: 'Stop the flood the hard way: empty the pit.' },
    { text: 'RING THE BELL', riddle: 'Make the bronze sing to call for help.' },
    { text: 'TURN THE WHEEL', riddle: 'Spin the iron valve on the wall.' },
    { text: 'BEAT THE CLOCK', riddle: 'Win a race against time itself.' },
    { text: 'BREAK THE LOCK', riddle: 'Force the shackle open.' },
    { text: 'CLIMB OUT', riddle: 'Leave the well the only way up.' },
    { text: 'HOLD YOUR BREATH', riddle: 'What to do when the water reaches your chin.' },
    { text: 'LIGHT THE LAMP', riddle: 'Chase the darkness out of the shaft.' },
    { text: 'DIVE DEEP', riddle: 'Go after the key at the very bottom.' },
    { text: 'STAY CALM', riddle: 'The best advice when water is rising.' },
  ];

  const DIFFICULTIES = {
    easy:   { label: 'Easy',   showPhrase: true,  limit: 180, penalty: 8,  hintCost: 10, bricks: 20, maxPerLetter: 2 },
    normal: { label: 'Normal', showPhrase: false, limit: 180, penalty: 10, hintCost: 15, bricks: 20, maxPerLetter: 2 },
    hard:   { label: 'Hard',   showPhrase: false, limit: 150, penalty: 15, hintCost: 20, bricks: 25, maxPerLetter: 1 },
  };

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /** Name of the brick that starts with the letter, or null. */
  function matchName(brick, letter) {
    const L = letter.toLowerCase();
    for (const n of brick.names) if (n[0] === L) return n;
    return null;
  }

  function lettersOf(text) { return text.replace(/[^A-Z]/g, '').split(''); }

  /** Generate a puzzle. opts: { difficulty, rng, phraseIndex } */
  function newPuzzle(opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const diffKey = DIFFICULTIES[opts.difficulty] ? opts.difficulty : 'normal';
    const diff = DIFFICULTIES[diffKey];
    const ph = PHRASES[opts.phraseIndex != null ? opts.phraseIndex : Math.floor(rng() * PHRASES.length)];
    const letters = lettersOf(ph.text);
    const needed = Array.from(new Set(letters));
    const used = new Set();
    const chosen = [];
    // One matching brick per needed letter, then a few extra matches (up to maxPerLetter) while room remains.
    const minDecoys = 5;
    const pools = {};
    for (const L of needed) pools[L] = shuffle(BRICKS.filter((b) => matchName(b, L)), rng);
    const take = (L) => {
      const b = pools[L].find((x) => !used.has(x.emoji));
      if (b) { used.add(b.emoji); chosen.push(b); }
      return b;
    };
    for (const L of needed) if (!take(L)) throw new Error('No brick for letter ' + L);
    if (diff.maxPerLetter > 1) {
      for (const L of shuffle(needed, rng)) {
        if (chosen.length >= diff.bricks - minDecoys) break;
        if (rng() < 0.5) take(L);
      }
    }
    // Decoys: prefer bricks that match NO letter in the phrase, so the grid is honest about decoys.
    const neededSet = new Set(needed);
    const decoys = shuffle(BRICKS.filter((b) => !used.has(b.emoji) && !b.names.some((n) => neededSet.has(n[0].toUpperCase()))), rng);
    while (chosen.length < diff.bricks && decoys.length) { const d = decoys.pop(); used.add(d.emoji); chosen.push(d); }
    const bricks = shuffle(chosen, rng).map((b, i) => ({ id: i, emoji: b.emoji, names: b.names.slice() }));
    return {
      difficulty: diffKey,
      phrase: ph.text,
      riddle: ph.riddle,
      words: ph.text.split(' ').map((w) => w.length),
      letters,
      bricks,
      limit: diff.limit,
      penalty: diff.penalty,
      hintCost: diff.hintCost,
      showPhrase: diff.showPhrase,
    };
  }

  /** Every letter of the phrase has at least one brick that matches it. */
  function isSolvable(p) {
    return p.letters.every((L) => p.bricks.some((b) => matchName(b, L)));
  }

  function createGame(puzzle) {
    return { puzzle, pos: 0, elapsed: 0, penaltyTime: 0, wrong: 0, hints: 0, presses: [], over: false, won: false };
  }

  function waterUsed(g) { return g.elapsed + g.penaltyTime; }
  function timeLeft(g) { return Math.max(0, g.puzzle.limit - waterUsed(g)); }
  function waterFrac(g) { return Math.min(1, waterUsed(g) / g.puzzle.limit); }

  /** Advance the clock by seconds. Returns true if the well flooded. */
  function tick(g, seconds) {
    if (g.over) return false;
    g.elapsed += seconds;
    return checkFlood(g);
  }
  function checkFlood(g) {
    if (!g.over && waterUsed(g) >= g.puzzle.limit) { g.over = true; g.won = false; return true; }
    return false;
  }

  /** Press a brick. Returns { ok, name, letter, flooded, solved } */
  function press(g, brickId) {
    if (g.over) return { ok: false, ignored: true };
    const b = g.puzzle.bricks[brickId];
    if (!b) return { ok: false, ignored: true };
    const letter = g.puzzle.letters[g.pos];
    const name = matchName(b, letter);
    if (name) {
      g.pos++;
      g.presses.push({ brickId, ok: true });
      const solved = g.pos >= g.puzzle.letters.length;
      if (solved) { g.over = true; g.won = true; }
      return { ok: true, name, letter, solved, flooded: false };
    }
    g.wrong++;
    g.penaltyTime += g.puzzle.penalty;
    g.presses.push({ brickId, ok: false });
    const flooded = checkFlood(g);
    return { ok: false, name: b.names[0], letter, solved: false, flooded };
  }

  /** Hint: returns the id of a brick matching the next letter; costs water. */
  function hint(g) {
    if (g.over) return null;
    const letter = g.puzzle.letters[g.pos];
    const b = g.puzzle.bricks.find((x) => matchName(x, letter));
    g.hints++;
    g.penaltyTime += g.puzzle.hintCost;
    const flooded = checkFlood(g);
    return { brickId: b ? b.id : null, letter, flooded };
  }

  /** Revealed phrase for display: letters known so far, '_' otherwise. Spaces kept. */
  function revealed(g) {
    let k = 0; let out = '';
    for (const ch of g.puzzle.phrase) {
      if (ch === ' ') { out += ' '; continue; }
      out += (g.puzzle.showPhrase || k < g.pos) ? ch : '_';
      k++;
    }
    return out;
  }

  /** Score: seconds of air left, minus nothing else; 0 on loss. */
  function score(g) { return g.won ? Math.ceil(timeLeft(g)) : 0; }

  const api = { BRICKS, PHRASES, DIFFICULTIES, newPuzzle, isSolvable, matchName, lettersOf, createGame, tick, press, hint, revealed, timeLeft, waterFrac, waterUsed, score };
  if (typeof window !== 'undefined') window.FindKeyEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
