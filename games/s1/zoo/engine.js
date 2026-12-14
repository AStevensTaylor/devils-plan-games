/* Zoo — pure game logic + bot AI (no DOM). Works in browser (window.ZooEngine) and Node (module.exports). */
(function () {
  'use strict';

  const ANIMALS = [
    { id: 0, emoji: '🦁', name: 'Lion' },
    { id: 1, emoji: '🐒', name: 'Monkey' },
    { id: 2, emoji: '🐘', name: 'Elephant' },
    { id: 3, emoji: '🦒', name: 'Giraffe' },
    { id: 4, emoji: '🐧', name: 'Penguin' },
  ];
  const N = 5;                 // board is N x N
  const CELLS = N * N;
  const PER_ANIMAL = 8;        // tiles of each animal in the bag
  const ROUNDS = 12;           // 12 rounds x 2 tiles + 1 starting centre tile = 25
  const START_CHIPS = 20;
  const PATTERN_PTS = 3;
  const COND_PTS = 4;
  const CENTER = 12;

  // All 3-cell straight windows (rows left->right, columns top->bottom).
  const WINDOWS = [];
  for (let r = 0; r < N; r++) for (let c = 0; c + 2 < N; c++) WINDOWS.push([r * N + c, r * N + c + 1, r * N + c + 2]);
  for (let c = 0; c < N; c++) for (let r = 0; r + 2 < N; r++) WINDOWS.push([r * N + c, (r + 1) * N + c, (r + 2) * N + c]);

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  function randomPattern(rng) { return shuffle([0, 1, 2, 3, 4], rng).slice(0, 3); }
  function randomCond(rng) { const p = shuffle([0, 1, 2, 3, 4], rng); return { more: p[0], less: p[1] }; }

  /** names[0] is the human ("You"). */
  function newGame(names, opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    let bag = [];
    for (let a = 0; a < ANIMALS.length; a++) for (let k = 0; k < PER_ANIMAL; k++) bag.push(a);
    bag = shuffle(bag, rng);
    const board = new Array(CELLS).fill(null);
    board[CENTER] = bag.pop();
    const players = names.map((name, i) => ({
      name, isHuman: i === 0, chips: opts.chips || START_CHIPS, spent: 0,
      pattern: randomPattern(rng), cond: randomCond(rng),
    }));
    return { board, bag, players, round: 0, rounds: ROUNDS, lots: null, rng, history: [] };
  }

  function emptyCells(board) { const out = []; for (let i = 0; i < CELLS; i++) if (board[i] === null) out.push(i); return out; }

  /** Starts the next round: draws two lots of two tiles each. */
  function drawLots(s) {
    if (s.round >= s.rounds) throw new Error('game over');
    if (s.bag.length < 4) throw new Error('bag empty');
    s.round++;
    s.bag = shuffle(s.bag, s.rng);
    s.lots = [[s.bag.pop(), s.bag.pop()], [s.bag.pop(), s.bag.pop()]];
    return s.lots;
  }

  function isLegalBid(s, i, bid) {
    return bid && (bid.lot === 0 || bid.lot === 1) && Number.isInteger(bid.amount) && bid.amount >= 0 && bid.amount <= s.players[i].chips;
  }

  /**
   * bids[i] = {lot: 0|1, amount}. Every bid is paid. Lot with FEWER total chips is used
   * (tie -> fewer bidders, then random). Highest bidder on the used lot places it
   * (tie -> fewer chips left after paying, then random). If nobody bid on it, placer = -1 (random placement).
   */
  function resolveBids(s, bids) {
    const rng = s.rng;
    bids.forEach((b, i) => { if (!isLegalBid(s, i, b)) throw new Error('illegal bid by ' + i); });
    const totals = [0, 0], counts = [0, 0];
    bids.forEach((b) => { totals[b.lot] += b.amount; counts[b.lot]++; });
    let used, why;
    if (totals[0] !== totals[1]) { used = totals[0] < totals[1] ? 0 : 1; why = 'fewer chips'; }
    else if (counts[0] !== counts[1]) { used = counts[0] < counts[1] ? 0 : 1; why = 'tie on chips, fewer bidders'; }
    else { used = rng() < 0.5 ? 0 : 1; why = 'complete tie, coin flip'; }
    bids.forEach((b, i) => { s.players[i].chips -= b.amount; s.players[i].spent += b.amount; });
    let placer = -1;
    const on = bids.map((b, i) => i).filter((i) => bids[i].lot === used);
    if (on.length) {
      const top = Math.max(...on.map((i) => bids[i].amount));
      let tied = on.filter((i) => bids[i].amount === top);
      const minChips = Math.min(...tied.map((i) => s.players[i].chips));
      tied = tied.filter((i) => s.players[i].chips === minChips);
      placer = tied[Math.floor(rng() * tied.length)];
    }
    const rejected = s.lots[1 - used];
    s.bag.push(...rejected);
    const tiles = s.lots[used].slice();
    const res = { used, why, totals, counts, placer, tiles, rejected: rejected.slice(), bids: bids.map((b) => ({ lot: b.lot, amount: b.amount })) };
    s.pending = res;
    return res;
  }

  /** placements = [{cell, animal}] for exactly the pending tiles. */
  function applyPlacement(s, placements) {
    const res = s.pending;
    if (!res) throw new Error('nothing to place');
    const want = res.tiles.slice().sort().join(',');
    const got = placements.map((p) => p.animal).sort().join(',');
    if (want !== got) throw new Error('wrong tiles');
    const cells = placements.map((p) => p.cell);
    if (new Set(cells).size !== cells.length) throw new Error('duplicate cell');
    cells.forEach((c) => { if (!(c >= 0 && c < CELLS) || s.board[c] !== null) throw new Error('cell not empty: ' + c); });
    placements.forEach((p) => { s.board[p.cell] = p.animal; });
    s.history.push(Object.assign({}, res, { placements }));
    s.pending = null;
    s.lots = null;
  }

  function randomPlacement(s, tiles) {
    const cells = shuffle(emptyCells(s.board), s.rng);
    return tiles.map((a, k) => ({ cell: cells[k], animal: a }));
  }

  function isOver(s) { return s.round >= s.rounds && !s.pending && !s.lots; }

  // ---------- Scoring ----------
  /** Returns list of windows (cell triples) where the pattern reads forwards or backwards. */
  function patternHits(board, pattern) {
    const hits = [];
    for (const w of WINDOWS) {
      const v = w.map((c) => board[c]);
      const fwd = v[0] === pattern[0] && v[1] === pattern[1] && v[2] === pattern[2];
      const rev = v[2] === pattern[0] && v[1] === pattern[1] && v[0] === pattern[2];
      if (fwd || rev) hits.push(w);
    }
    return hits;
  }
  function countAnimal(board, a) { let n = 0; for (const x of board) if (x === a) n++; return n; }
  function condMet(board, cond) { return countAnimal(board, cond.more) > countAnimal(board, cond.less); }
  function scoreOf(board, p) {
    const hits = patternHits(board, p.pattern).length;
    const met = condMet(board, p.cond);
    return { hits, met, total: hits * PATTERN_PTS + (met ? COND_PTS : 0) };
  }
  function finalStandings(s) {
    const rows = s.players.map((p, i) => Object.assign({ i, name: p.name, chips: p.chips }, scoreOf(s.board, p)));
    rows.sort((a, b) => b.total - a.total || b.chips - a.chips);
    // rank: shared only when total AND chips tie
    rows.forEach((r, k) => { r.rank = k > 0 && rows[k - 1].total === r.total && rows[k - 1].chips === r.chips ? rows[k - 1].rank : k + 1; });
    return rows;
  }

  // ---------- Bot AI ----------
  /** Heuristic value of a board for a player (higher = better). */
  function evalBoard(board, p) {
    let v = 0;
    const pat = p.pattern;
    for (const w of WINDOWS) {
      const vals = w.map((c) => board[c]);
      let best = 0;
      for (const seq of [pat, [pat[2], pat[1], pat[0]]]) {
        let k = 0, ok = true;
        for (let j = 0; j < 3; j++) {
          if (vals[j] === null) continue;
          if (vals[j] === seq[j]) k++; else { ok = false; break; }
        }
        if (!ok) continue;
        const sc = k === 3 ? PATTERN_PTS : k === 2 ? 0.9 : k === 1 ? 0.15 : 0.02;
        if (sc > best) best = sc;
      }
      v += best;
    }
    v += condValue(board, p.cond);
    return v;
  }
  function condValue(board, cond) {
    const d = countAnimal(board, cond.more) - countAnimal(board, cond.less);
    return (d > 0 ? COND_PTS * 0.8 : 0) + 0.6 * Math.max(-3, Math.min(3, d));
  }

  /** Best placement of `tiles` for player p. Returns {placements, value}. */
  function bestPlacement(board, p, tiles, rng) {
    const empty = emptyCells(board);
    const b = board.slice();
    let best = null, bestV = -Infinity;
    if (tiles.length === 1 || empty.length === 1) {
      for (const c of empty) { b[c] = tiles[0]; const v = evalBoard(b, p) + (rng ? rng() * 1e-3 : 0); b[c] = null; if (v > bestV) { bestV = v; best = [{ cell: c, animal: tiles[0] }]; } }
      return { placements: best, value: bestV };
    }
    const same = tiles[0] === tiles[1];
    for (let x = 0; x < empty.length; x++) {
      for (let y = same ? x + 1 : 0; y < empty.length; y++) {
        if (x === y) continue;
        const c1 = empty[x], c2 = empty[y];
        b[c1] = tiles[0]; b[c2] = tiles[1];
        const v = evalBoard(b, p) + (rng ? rng() * 1e-3 : 0);
        b[c1] = null; b[c2] = null;
        if (v > bestV) { bestV = v; best = [{ cell: c1, animal: tiles[0] }, { cell: c2, animal: tiles[1] }]; }
      }
    }
    return { placements: best, value: bestV };
  }

  /** Bot decides a bid {lot, amount}. Uses only its own secret info + public board/lots/chips. */
  function botBid(s, i) {
    const rng = s.rng, p = s.players[i], board = s.board;
    const base = evalBoard(board, p);
    const roundsLeft = s.rounds - s.round + 1;
    const lotInfo = s.lots.map((tiles) => {
      const place = bestPlacement(board, p, tiles).value - base;
      // If someone else places: only the animal counts reliably matter (assume roughly neutral positions).
      const cnt = board.slice(); const e = emptyCells(cnt);
      cnt[e[0]] = tiles[0]; cnt[e[1]] = tiles[1];
      const other = condValue(cnt, p.cond) - condValue(board, p.cond);
      return { place, other };
    });
    const pref = lotInfo[0].place >= lotInfo[1].place ? 0 : 1;
    const want = lotInfo[pref].place - lotInfo[pref].other; // value of being the placer
    const perRound = p.chips / roundsLeft;
    if (roundsLeft === 1) return { lot: pref, amount: p.chips };
    // Veto: the other lot hurts my condition badly and placing my favourite is not worth much.
    const alt = 1 - pref;
    if (lotInfo[alt].other < -1.2 && want < 1.5 && rng() < 0.5) {
      const amt = Math.min(p.chips, Math.round(perRound * (1 + rng())));
      return { lot: alt, amount: Math.max(0, amt) };
    }
    let factor = 0.4 + Math.min(2.2, Math.max(0, want) / 1.5);
    factor *= 0.6 + rng() * 0.8;
    let amt = Math.round(perRound * factor);
    if (want < 0.3 && rng() < 0.4) amt = 0;
    amt = Math.max(0, Math.min(p.chips, amt));
    return { lot: pref, amount: amt };
  }

  function botPlace(s, i) {
    return bestPlacement(s.board, s.players[i], s.pending.tiles, s.rng).placements;
  }

  const api = {
    ANIMALS, N, CELLS, ROUNDS, START_CHIPS, PATTERN_PTS, COND_PTS, PER_ANIMAL, WINDOWS, CENTER,
    newGame, drawLots, resolveBids, applyPlacement, randomPlacement, isOver, isLegalBid, emptyCells,
    patternHits, countAnimal, condMet, scoreOf, finalStandings, evalBoard, bestPlacement, botBid, botPlace,
  };
  if (typeof window !== 'undefined') window.ZooEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
