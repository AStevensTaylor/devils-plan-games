/* Word Tower — pure engine (no DOM). Works in the browser (window.WordTowerEngine) and Node (module.exports). */
(function () {
  'use strict';

  const W = (s) => s.trim().split(/\s+/);
  const CATEGORIES = [
    { name: 'Animals', emoji: '🐾', words: W(`CAT DOG COW PIG FOX OWL BAT RAT ANT BEE ELK YAK EMU APE HEN GNU BEAR DEER FROG GOAT LION WOLF SEAL MOLE TOAD DUCK SWAN CROW HAWK CRAB CLAM ORCA MULE HARE LAMB CALF PONY BOAR LYNX PUMA MINK NEWT SLUG WORM MOTH WASP MOUSE HORSE SHEEP TIGER ZEBRA CAMEL LLAMA OTTER PANDA SKUNK SNAKE MOOSE HIPPO RHINO KOALA LEMUR HYENA BISON GOOSE EAGLE SHARK WHALE SQUID MONKEY RABBIT DONKEY BADGER BEAVER TURTLE PARROT LIZARD JAGUAR WALRUS FERRET GIRAFFE OCTOPUS HAMSTER GORILLA PENGUIN DOLPHIN CHEETAH LEOPARD KANGAROO`) },
    { name: 'Fruits', emoji: '🍎', words: W(`FIG DATE PEAR PLUM LIME KIWI APPLE LEMON MANGO MELON GRAPE PEACH BERRY GUAVA OLIVE PRUNE CHERRY BANANA ORANGE PAPAYA LYCHEE QUINCE DURIAN RAISIN APRICOT AVOCADO COCONUT CURRANT KUMQUAT PERSIMMON PINEAPPLE NECTARINE TANGERINE STRAWBERRY BLUEBERRY RASPBERRY GRAPEFRUIT POMELO`) },
    { name: 'Colors', emoji: '🎨', words: W(`RED TAN BLUE PINK GOLD GRAY GREY TEAL NAVY ROSE RUBY JADE CYAN AQUA PLUM BLACK WHITE GREEN BROWN BEIGE CORAL IVORY LILAC OLIVE MAUVE AMBER CREAM KHAKI PEACH LEMON OCHRE SEPIA ORANGE PURPLE YELLOW SILVER VIOLET INDIGO MAROON SALMON BRONZE COPPER CRIMSON SCARLET MAGENTA EMERALD LAVENDER TURQUOISE`) },
    { name: 'Sports', emoji: '⚽', words: W(`GOLF POLO JUDO SUMO RUGBY DARTS KENDO CHESS TENNIS SOCCER HOCKEY BOXING ROWING DIVING KARATE SQUASH RACING SKIING SAILING SURFING FENCING ARCHERY CRICKET BOWLING CYCLING CURLING NETBALL SKATING RUNNING BASEBALL LACROSSE HANDBALL SWIMMING FOOTBALL VOLLEYBALL BADMINTON TAEKWONDO`) },
    { name: 'Body parts', emoji: '💪', words: W(`ARM LEG EYE EAR LIP HIP JAW TOE RIB GUM SHIN KNEE HAND FOOT NOSE NECK CHIN HEEL BACK HAIR SKIN NAIL BROW LUNG LIVER HEART ELBOW WRIST ANKLE THUMB TOOTH TEETH SPINE SKULL CHEST MOUTH BRAIN BELLY CHEEK TONGUE THROAT FINGER KIDNEY SHOULDER STOMACH`) },
    { name: 'Kitchen', emoji: '🍳', words: W(`POT PAN CUP MUG JAR LID BOWL FORK OVEN SINK TRAY KNIFE SPOON PLATE LADLE WHISK GRILL STOVE TONGS SIEVE APRON GLASS MIXER KETTLE GRATER FRIDGE PEELER TEAPOT SAUCER TOASTER BLENDER SKILLET SPATULA COLANDER`) },
    { name: 'Jobs', emoji: '💼', words: W(`VET SPY CHEF COOK POET MONK NURSE PILOT JUDGE BAKER TUTOR CLERK MINER ACTOR MAYOR GUARD MEDIC COACH SCOUT FARMER DOCTOR LAWYER WAITER SINGER DANCER AUTHOR EDITOR BARBER SAILOR DRIVER BANKER ARTIST TAILOR DENTIST BUTCHER PLUMBER SOLDIER TEACHER CASHIER FIREMAN`) },
    { name: 'Weather', emoji: '⛅', words: W(`FOG DEW ICE RAIN SNOW HAIL WIND MIST GALE SMOG HAZE HEAT SLEET STORM CLOUD SUNNY FROST HUMID FLOOD WINDY RAINY FOGGY BREEZE SHOWER CLOUDY SQUALL THUNDER DRIZZLE TORNADO CYCLONE TYPHOON MONSOON RAINBOW BLIZZARD LIGHTNING`) },
    { name: 'Instruments', emoji: '🎵', words: W(`DRUM HARP LUTE OBOE TUBA BELL GONG HORN FIFE FLUTE PIANO ORGAN BANJO CELLO VIOLA BUGLE SITAR KAZOO GUITAR VIOLIN CORNET CYMBAL TRUMPET BASSOON UKULELE BAGPIPE MARIMBA CLARINET TROMBONE TRIANGLE HARMONICA ACCORDION XYLOPHONE SAXOPHONE`) },
    { name: 'Clothing', emoji: '👕', words: W(`HAT CAP TIE BRA SOCK SHOE BOOT COAT VEST ROBE GOWN BELT SUIT SCARF SKIRT DRESS SHIRT PANTS JEANS GLOVE CLOAK APRON BERET BLOUSE JACKET HOODIE SHORTS SANDAL KIMONO PONCHO TUXEDO MITTEN BLAZER TIGHTS SWEATER SLIPPER PAJAMAS`) },
    { name: 'Vehicles', emoji: '🚗', words: W(`CAR BUS VAN CAB JET SUB TAXI TRAM SHIP BOAT RAFT BIKE SLED JEEP YACHT TRAIN TRUCK PLANE CANOE KAYAK FERRY WAGON BLIMP MOPED SEDAN BUGGY LORRY ROCKET GLIDER SCOOTER TRACTOR CARRIAGE AIRPLANE HELICOPTER SUBMARINE`) },
    { name: 'Countries', emoji: '🌍', words: W(`CHAD CUBA FIJI IRAN IRAQ LAOS MALI OMAN PERU TOGO CHILE CHINA EGYPT GHANA HAITI INDIA ITALY JAPAN KENYA NEPAL QATAR SPAIN SUDAN KOREA YEMEN FRANCE BRAZIL CANADA GREECE MEXICO NORWAY POLAND RUSSIA SWEDEN TURKEY ISRAEL JORDAN PANAMA BELGIUM GERMANY IRELAND VIETNAM ICELAND MOROCCO AUSTRIA FINLAND DENMARK`) },
  ];
  // de-duplicate within each category
  CATEGORIES.forEach((c) => { c.words = Array.from(new Set(c.words)); });

  // Round setup: number of words (= team size), seconds on the clock, prize for clearing it.
  const ROUNDS = [
    { words: 4, seconds: 240, prize: 10, minLen: 3, maxLen: 6 },
    { words: 5, seconds: 300, prize: 30, minLen: 3, maxLen: 7 },
    { words: 6, seconds: 360, prize: 60, minLen: 3, maxLen: 8 },
  ];
  const TOWER_WIDTH = 6;      // blocks per layer of the tower
  const HINT_COST = 20;       // seconds deducted per hint

  const A = 65;
  function counts(str) { const c = new Array(26).fill(0); for (const ch of str) c[ch.charCodeAt(0) - A]++; return c; }
  function fits(wc, pc) { for (let i = 0; i < 26; i++) if (wc[i] > pc[i]) return false; return true; }
  function sub(pc, wc) { const r = pc.slice(); for (let i = 0; i < 26; i++) r[i] -= wc[i]; return r; }
  function total(c) { let s = 0; for (const v of c) s += v; return s; }

  /**
   * Find k distinct words from `words` (excluding `used`) whose letters exactly equal pool counts `pc`.
   * Returns an array of words or null. Backtracking with memo; fast for list sizes here.
   */
  function solve(pc, k, words, used) {
    const usedSet = new Set(used || []);
    const cand = words.filter((w) => !usedSet.has(w)).map((w) => ({ w, c: counts(w), n: w.length }))
      .filter((x) => fits(x.c, pc));
    const memo = new Set();
    function rec(p, k, start) {
      const t = total(p);
      if (k === 0) return t === 0 ? [] : null;
      if (t === 0) return null;
      const key = p.join(',') + '|' + k + '|' + start;
      if (memo.has(key)) return null;
      for (let i = start; i < cand.length; i++) {
        const x = cand[i];
        if (x.n > t) continue;
        if (k === 1 && x.n !== t) continue;
        if (!fits(x.c, p)) continue;
        const r = rec(sub(p, x.c), k - 1, i + 1);
        if (r) return [x.w].concat(r);
      }
      memo.add(key);
      return null;
    }
    return rec(pc, k, 0);
  }

  function defaultRng() { return Math.random(); }
  function shuffle(arr, rng) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /** Pick three distinct categories for a match. */
  function pickCategories(rng) { rng = rng || defaultRng; return shuffle(CATEGORIES.map((c, i) => i), rng).slice(0, ROUNDS.length); }

  /** Generate a puzzle for round index r using category index ci. Solvable by construction. */
  function generateRound(r, ci, rng) {
    rng = rng || defaultRng;
    const cfg = ROUNDS[r];
    const cat = CATEGORIES[ci];
    const pool = cat.words.filter((w) => w.length >= cfg.minLen && w.length <= cfg.maxLen);
    let chosen = null;
    for (let tries = 0; tries < 200 && !chosen; tries++) {
      const pick = shuffle(pool, rng).slice(0, cfg.words);
      // prefer some length variety and not all 3-letter words
      const len = pick.reduce((s, w) => s + w.length, 0);
      if (len < cfg.words * 3.6 && tries < 150) continue;
      chosen = pick;
    }
    const letters = shuffle(chosen.join('').split(''), rng);
    const blocks = letters.map((ch, id) => ({ id, ch }));
    return { round: r, category: cat.name, emoji: cat.emoji, words: cat.words, needed: cfg.words,
      seconds: cfg.seconds, prize: cfg.prize, solution: chosen.slice().sort(), blocks };
  }

  /** Mutable state for a round in progress. */
  function newState(puzzle) {
    return { puzzle, free: puzzle.blocks.map(() => true), placed: [], current: [], hintTarget: null, hintLevel: 0 };
  }
  const freeIds = (st) => st.puzzle.blocks.filter((b) => st.free[b.id]).map((b) => b.id);
  const poolString = (st) => freeIds(st).map((id) => st.puzzle.blocks[id].ch).join('');
  const currentWord = (st) => st.current.map((id) => st.puzzle.blocks[id].ch).join('');
  const slotsLeft = (st) => st.puzzle.needed - st.placed.length;

  function pickBlock(st, id) {
    if (id == null || !st.free[id]) return false;
    st.free[id] = false; st.current.push(id); return true;
  }
  /** Pick a free block with letter ch (topmost = highest id first). Returns the id or null. */
  function pickLetter(st, ch) {
    ch = String(ch).toUpperCase();
    for (let i = st.puzzle.blocks.length - 1; i >= 0; i--) {
      if (st.free[i] && st.puzzle.blocks[i].ch === ch) { pickBlock(st, i); return i; }
    }
    return null;
  }
  function unpick(st) { const id = st.current.pop(); if (id == null) return null; st.free[id] = true; return id; }
  function unpickId(st, id) { const i = st.current.indexOf(id); if (i < 0) return false; st.current.splice(i, 1); st.free[id] = true; return true; }
  function clearCurrent(st) { while (st.current.length) unpick(st); }

  /** Try to place the word currently spelled. Returns {ok, word, reason}. */
  function submit(st) {
    const word = currentWord(st);
    if (slotsLeft(st) <= 0) return { ok: false, word, reason: 'All word slots are already filled.' };
    if (word.length < 3) return { ok: false, word, reason: 'Words need at least 3 blocks.' };
    if (!st.puzzle.words.includes(word)) return { ok: false, word, reason: `${word} isn't on the ${st.puzzle.category} list.` };
    if (st.placed.some((p) => p.word === word)) return { ok: false, word, reason: `${word} is already placed.` };
    const remaining = freeIds(st).length;
    if (slotsLeft(st) === 1 && remaining > 0) return { ok: false, word, reason: `Last word must use every block (${remaining} would be left over).` };
    if (slotsLeft(st) > 1 && remaining < 3 * (slotsLeft(st) - 1)) return { ok: false, word, reason: 'Too few blocks would remain for the other words.' };
    st.placed.push({ word, ids: st.current.slice() });
    st.current = [];
    if (st.hintTarget === word) { st.hintTarget = null; st.hintLevel = 0; }
    return { ok: true, word };
  }
  /** Return a placed word's blocks to the tower. */
  function dismantle(st, idx) {
    const p = st.placed[idx]; if (!p) return null;
    clearCurrent(st);
    p.ids.forEach((id) => { st.free[id] = true; });
    st.placed.splice(idx, 1);
    return p.word;
  }
  const isSolved = (st) => st.placed.length === st.puzzle.needed && freeIds(st).length === 0;

  /** Can the round still be finished from here (current spelling returned to the tower)? Returns words or null. */
  function completion(st) {
    const pc = counts(poolString(st) + currentWord(st));
    return solve(pc, slotsLeft(st), st.puzzle.words, st.placed.map((p) => p.word));
  }

  /**
   * Teammate hint. Escalates on the same target word:
   *  level 1 -> first letter + length; level 2 -> full word.
   * If the board is a dead end, suggests which placed word to take apart.
   */
  function hint(st) {
    const done = completion(st);
    if (!done) {
      // find a single placed word whose removal makes it solvable
      for (let i = st.placed.length - 1; i >= 0; i--) {
        const others = st.placed.filter((_, j) => j !== i).map((p) => p.word);
        const pc = counts(poolString(st) + currentWord(st) + st.placed[i].word);
        if (solve(pc, slotsLeft(st) + 1, st.puzzle.words, others)) return { type: 'undo', index: i, word: st.placed[i].word };
      }
      return { type: 'reset' };
    }
    if (!st.hintTarget || !done.includes(st.hintTarget)) { st.hintTarget = done[Math.floor(Math.random() * done.length)]; st.hintLevel = 0; }
    st.hintLevel = Math.min(2, st.hintLevel + 1);
    const w = st.hintTarget;
    return st.hintLevel === 1 ? { type: 'clue', word: w, first: w[0], length: w.length } : { type: 'word', word: w };
  }

  const api = { CATEGORIES, ROUNDS, TOWER_WIDTH, HINT_COST, counts, solve, pickCategories, generateRound, newState,
    freeIds, poolString, currentWord, slotsLeft, pickBlock, pickLetter, unpick, unpickId, clearCurrent, submit,
    dismantle, isSolved, completion, hint };
  if (typeof window !== 'undefined') window.WordTowerEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
