/*
 * Either Or — pure game logic + bot AI (no DOM).
 * Browser: window.EitherOrEngine. Node: module.exports.
 *
 * The match is a fixed sequence of "either/or" choices and 4 mini-games.
 * game.js (and the Node sim) drive the sequence; this file resolves each step.
 */
(function (root) {
  'use strict';

  const E = {};
  E.N = 9;                 // You + 8 bots
  E.START_PIECES = 1;
  E.GOOD_NEEDED = 5;       // Greater Good majority (of 9)
  E.SAVE_PIECES = 6;       // pieces needed (choice 9) for 1 elimination
  E.CONTAIN_MAX = 7;       // containment pays if this many or fewer tiles are placed
  E.BOARD = 7;             // Lay the Grass board size
  E.CUBE_LIMIT = 30;       // seconds per cube puzzle
  E.RECT_LIMIT = 120;      // seconds for Count the Rectangles
  E.MEMO_SECONDS = 20;     // memory poker study time
  E.LETTERS = 'ABCDEFGHIJKLMNOP'.split('');

  const ri = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
  const shuffle = (arr, rng) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  E.shuffle = shuffle;

  // ---------------------------------------------------------------- setup
  E.createGame = function (names, rng) {
    rng = rng || Math.random;
    const players = names.map((name, i) => ({
      id: i, name, isHuman: i === 0,
      skill: i === 0 ? 0.7 : 0.45 + rng() * 0.45,   // puzzle skill (bots)
      memory: i === 0 ? 0.7 : 0.45 + rng() * 0.4,   // memory poker recall (bots)
      points: 0, pieces: E.START_PIECES, r1: 0, c: {},
    }));
    return { rng, players, ledger: [], pieceLedger: [], mg1Order: players.map((p) => p.id) };
  };

  E.addPoints = function (s, pid, d, why) {
    if (!d) return;
    s.players[pid].points += d; s.ledger.push({ pid, d, why });
  };
  E.addPieces = function (s, pid, d, why) {
    if (!d) return;
    s.players[pid].pieces += d; s.pieceLedger.push({ pid, d, why });
  };

  /** Standings best -> worst: points desc, then Count-the-Cubes rank. */
  E.standings = function (s) {
    return s.players.slice().sort((a, b) => (b.points - a.points) || (a.r1 - b.r1)).map((p) => p.id);
  };
  E.position = (s, pid) => E.standings(s).indexOf(pid); // 0 = top

  // --------------------------------------------------------- choice 1
  E.botChoice1 = function (s, p) {
    const weak = p.skill < 0.6;
    return s.rng() < (weak ? 0.6 : 0.2) ? 'insurance' : 'bonus';
  };

  // ------------------------------------------------ mini game 1: cubes
  /** Plane-partition stack: h[r][c] never increases toward the viewer, so every cube is deducible. */
  E.genCubes = function (rng, size, maxH) {
    size = size || 4; maxH = maxH || 4;
    for (;;) {
      const h = [];
      for (let r = 0; r < size; r++) {
        h.push([]);
        for (let c = 0; c < size; c++) {
          const cap = Math.min(r > 0 ? h[r - 1][c] : maxH, c > 0 ? h[r][c - 1] : maxH);
          const lo = Math.max(0, Math.ceil(cap / 3));
          h[r].push(cap === 0 ? 0 : ri(rng, lo, cap));
        }
      }
      const total = E.cubeCount(h);
      if (total >= 10 && total <= 34 && h[0][0] >= 2) return { h, size, total };
    }
  };
  E.cubeCount = (h) => h.reduce((a, row) => a + row.reduce((x, y) => x + y, 0), 0);
  E.botCubes = function (s, p, puz) {
    const rng = s.rng;
    const ok = rng() < 0.5 + 0.42 * p.skill;
    let time = (5 + puz.total * 0.4) * (1.5 - p.skill) * (0.75 + 0.5 * rng());
    time = Math.min(E.CUBE_LIMIT, Math.round(time * 10) / 10);
    const answer = ok ? puz.total : Math.max(1, puz.total + (rng() < 0.5 ? -1 : 1) * ri(rng, 1, 3));
    return { answer, time };
  };
  /** results[pid] = {correct, time}; writes p.r1 (0 = best) and s.mg1Order. */
  E.rankMG1 = function (s, results) {
    const order = s.players.map((p) => p.id).sort((a, b) =>
      (results[b].correct - results[a].correct) || (results[a].time - results[b].time) || (a - b));
    order.forEach((pid, i) => { s.players[pid].r1 = i; });
    s.mg1Order = order;
    return order;
  };

  // ----------------------------------------------- choice 2 + mini game 2
  E.botChoice2 = function (s, p) {
    const pIndiv = p.skill > 0.75 ? 0.75 : p.skill > 0.6 ? 0.4 : 0.15;
    return s.rng() < pIndiv ? 'individual' : 'team';
  };

  E.listRects = function (grid, target) {
    const R = grid.length, C = grid[0].length, out = [];
    for (let r1 = 0; r1 < R; r1++) for (let c1 = 0; c1 < C; c1++)
      for (let r2 = r1; r2 < R; r2++) for (let c2 = c1; c2 < C; c2++) {
        let sum = 0;
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) sum += grid[r][c];
        if (target == null || sum === target) out.push({ r1, c1, r2, c2, sum });
      }
    return out;
  };
  E.genRects = function (rng, rows, cols) {
    rows = rows || 3; cols = cols || 4;
    for (;;) {
      const grid = [];
      for (let r = 0; r < rows; r++) { grid.push([]); for (let c = 0; c < cols; c++) grid[r].push(ri(rng, 1, 6)); }
      const all = E.listRects(grid, null), counts = {};
      all.forEach((x) => { counts[x.sum] = (counts[x.sum] || 0) + 1; });
      const cands = Object.keys(counts).map(Number).filter((t) => t >= 7 && counts[t] >= 3 && counts[t] <= 7);
      if (!cands.length) continue;
      const target = cands[Math.floor(rng() * cands.length)];
      return { grid, target, count: counts[target] };
    }
  };
  E.botRects = function (s, p, puz) {
    const rng = s.rng;
    const ok = rng() < 0.4 + 0.45 * p.skill;
    const answer = ok ? puz.count : Math.max(0, puz.count + (rng() < 0.6 ? -1 : 1) * ri(rng, 1, 2));
    const time = Math.min(E.RECT_LIMIT, Math.round((25 + 45 * rng()) * (1.5 - p.skill)));
    return { answer, time };
  };

  /** Teams of 3 among team-choosers. Leftovers (worst Count-the-Cubes ranks) are forced solo. */
  E.formTeams = function (s, teamPids) {
    const byRank = teamPids.slice().sort((a, b) => s.players[a].r1 - s.players[b].r1);
    const extra = byRank.length % 3;
    const forced = extra ? byRank.slice(byRank.length - extra) : [];
    const pool = shuffle(byRank.slice(0, byRank.length - extra), s.rng);
    const teams = [];
    for (let i = 0; i < pool.length; i += 3) {
      const members = pool.slice(i, i + 3);
      // House rule: the rep is the member with the worst Count-the-Cubes rank.
      const rep = members.slice().sort((a, b) => s.players[b].r1 - s.players[a].r1)[0];
      teams.push({ members, rep });
    }
    return { teams, forced };
  };
  /** Most-voted answer; ties go to the human's answer if tied, else the rep's. */
  E.teamAnswer = function (team, answers) {
    const cnt = {};
    team.members.forEach((m) => { cnt[answers[m]] = (cnt[answers[m]] || 0) + 1; });
    const best = Math.max(...Object.values(cnt));
    const tied = Object.keys(cnt).filter((k) => cnt[k] === best).map(Number);
    if (tied.length === 1) return tied[0];
    const human = team.members.find((m) => m === 0);
    if (human != null && tied.includes(answers[human])) return answers[human];
    if (tied.includes(answers[team.rep])) return answers[team.rep];
    return tied[0];
  };

  // choice 3-1 (winning team) / 3-2 (losing team): each member votes
  E.botVoteWin = function (s, p, team) {
    if (p.id === team.rep) return 'monopolize';
    const repPos = E.position(s, team.rep), myPos = E.position(s, p.id);
    if (myPos <= 2 && repPos >= E.N - 3 && s.rng() < 0.4) return 'monopolize'; // generous leader
    return 'sacrifice';
  };
  E.botVoteLose = function (s, p, team) {
    if (p.id === team.rep) return 'punish';
    const repPos = E.position(s, team.rep), myPos = E.position(s, p.id);
    if (myPos <= 2 && repPos >= E.N - 3 && s.rng() < 0.4) return 'punish';
    return 'sacrifice';
  };
  E.majority = function (votes, a, b) {
    const na = votes.filter((v) => v === a).length;
    return na * 2 > votes.length ? a : b;
  };
  /** Apply team outcome. won: bool, option: chosen option. */
  E.applyTeam = function (s, team, won, option) {
    team.members.forEach((m) => {
      const isRep = m === team.rep;
      if (won) E.addPoints(s, m, option === 'monopolize' ? (isRep ? 5 : 1) : (isRep ? 1 : 3), 'Team win (' + option + ')');
      else E.addPoints(s, m, option === 'sacrifice' ? (isRep ? -3 : 0) : (isRep ? 0 : -2), 'Team loss (' + option + ')');
    });
  };
  E.applySolo = function (s, pid, won) { E.addPoints(s, pid, won ? 7 : -3, 'Solo ' + (won ? 'win' : 'loss')); };

  // choice 3-3
  E.botChoice33 = function (s, p) {
    const pos = E.position(s, p.id);
    if (p.skill > 0.72) return s.rng() < 0.8 ? 'challenge' : 'safety';
    if (pos >= E.N - 3) return s.rng() < 0.45 ? 'challenge' : 'safety';
    return s.rng() < 0.2 ? 'challenge' : 'safety';
  };
  /** entries: [{pid, answer, time}] ; returns winner pid or null. */
  E.raceWinner = function (entries, count) {
    const ok = entries.filter((e) => e.answer === count).sort((a, b) => (a.time - b.time) || (a.pid - b.pid));
    return ok.length ? ok[0].pid : null;
  };

  // choice 4
  E.botChoice4 = function (s, p) {
    const pos = E.position(s, p.id);
    const pr = pos <= 2 ? 0.7 : pos <= 5 ? 0.5 : 0.2;
    return s.rng() < pr ? 'good' : 'personal';
  };

  // ------------------------------------------------ mini game 3: grass
  E.normCells = function (cells) {
    const mr = Math.min(...cells.map((c) => c[0])), mc = Math.min(...cells.map((c) => c[1]));
    return cells.map((c) => [c[0] - mr, c[1] - mc]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  };
  const key = (cells) => cells.map((c) => c[0] + ',' + c[1]).join(';');
  E.connected = function (cells) {
    if (!cells.length) return false;
    const set = new Set(cells.map((c) => c[0] + ',' + c[1]));
    const seen = new Set([cells[0][0] + ',' + cells[0][1]]), st = [cells[0]];
    while (st.length) {
      const [r, c] = st.pop();
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
        const k = (r + dr) + ',' + (c + dc);
        if (set.has(k) && !seen.has(k)) { seen.add(k); st.push([r + dr, c + dc]); }
      });
    }
    return seen.size === cells.length;
  };
  E.genTile = function (rng) {
    const size = ri(rng, 4, 6);
    const cells = [[0, 0]], set = new Set(['0,0']);
    while (cells.length < size) {
      const [r, c] = cells[Math.floor(rng() * cells.length)];
      const [dr, dc] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rng() * 4)];
      const k = (r + dr) + ',' + (c + dc);
      if (!set.has(k)) { set.add(k); cells.push([r + dr, c + dc]); }
    }
    return { cells: E.normCells(cells), value: size + ri(rng, 0, 2) };
  };
  E.rotate = (cells) => E.normCells(cells.map(([r, c]) => [c, -r]));
  E.flip = (cells) => E.normCells(cells.map(([r, c]) => [r, -c]));
  E.orientations = function (cells) {
    const out = [], seen = new Set();
    let cur = E.normCells(cells);
    for (let f = 0; f < 2; f++) {
      for (let i = 0; i < 4; i++) {
        const k = key(cur);
        if (!seen.has(k)) { seen.add(k); out.push(cur); }
        cur = E.rotate(cur);
      }
      cur = E.flip(cur);
    }
    return out;
  };
  /** Cut variants for Defensive: remove 1 cell, or 2 orthogonally adjacent cells, staying connected. */
  E.cutVariants = function (cells) {
    const out = [];
    const ok = (rest) => rest.length >= 1 && E.connected(rest);
    for (let i = 0; i < cells.length; i++) {
      const rest = cells.filter((_, j) => j !== i);
      if (ok(rest)) out.push({ cells: E.normCells(rest), cut: [cells[i]] });
    }
    for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i], b = cells[j];
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) continue;
      const rest = cells.filter((_, k) => k !== i && k !== j);
      if (ok(rest)) out.push({ cells: E.normCells(rest), cut: [a, b] });
    }
    return out;
  };
  E.validCut = function (cells, removedIdx) {
    if (removedIdx.length > 2) return false;
    if (removedIdx.length === 2) {
      const a = cells[removedIdx[0]], b = cells[removedIdx[1]];
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) !== 1) return false;
    }
    const rest = cells.filter((_, i) => !removedIdx.includes(i));
    return rest.length >= 1 && E.connected(rest);
  };

  E.newBoard = function () {
    const b = [];
    for (let r = 0; r < E.BOARD; r++) { b.push([]); for (let c = 0; c < E.BOARD; c++) b[r].push({ tile: null, tree: false, manhole: 0 }); }
    return b;
  };
  E.canObstacle = (board, r, c) => r >= 0 && c >= 0 && r < E.BOARD && c < E.BOARD && !board[r][c].tree && !board[r][c].manhole && board[r][c].tile == null;
  E.absCells = (cells, r0, c0) => cells.map(([r, c]) => [r + r0, c + c0]);
  E.canPlace = function (board, cells, r0, c0) {
    return cells.every(([r, c]) => {
      const R = r + r0, C = c + c0;
      return R >= 0 && C >= 0 && R < E.BOARD && C < E.BOARD && !board[R][C].tree && board[R][C].tile == null;
    });
  };
  E.placements = function (board, cells) {
    const out = [];
    E.orientations(cells).forEach((o) => {
      for (let r = 0; r < E.BOARD; r++) for (let c = 0; c < E.BOARD; c++)
        if (E.canPlace(board, o, r, c)) out.push(E.absCells(o, r, c));
    });
    return out;
  };
  E.place = function (board, pid, abs) { abs.forEach(([r, c]) => { board[r][c].tile = pid; }); };
  E.contact = function (A, B) {
    const set = new Set(B.map((c) => c[0] + ',' + c[1]));
    let n = 0;
    A.forEach(([r, c]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => { if (set.has((r + dr) + ',' + (c + dc))) n++; }));
    return n;
  };
  E.manholeSum = (board, abs) => abs.reduce((a, [r, c]) => a + board[r][c].manhole, 0);

  /** Turn order for Lay the Grass = Count-the-Cubes rank. */
  E.grassOrder = (s) => s.mg1Order.slice();

  E.botChoice5 = function (s, p) { return s.rng() < 0.25 + 0.5 * p.skill ? 'info' : 'points'; };
  /** choices 6/7/8 for a bot. knowsTile: info players decide after seeing their tile. */
  E.botChoices678 = function (s, p, tile, knowsTile) {
    const order = E.grassOrder(s), idx = order.indexOf(p.id), rng = s.rng;
    let c6;
    if (knowsTile) c6 = (idx <= 4 || tile.cells.length <= 4) && rng() < 0.85 ? 'aggressive' : 'defensive';
    else c6 = idx <= 3 && rng() < 0.7 ? 'aggressive' : 'defensive';
    let c7, partner = null;
    if (idx <= 4 && rng() < 0.7) c7 = 'containment';
    else {
      c7 = 'winwin';
      partner = idx > 0 ? order[idx - 1] : order[1];
    }
    const c8 = rng() < 0.5 ? 'tree' : 'manhole';
    return { c6, c7, partner, c8 };
  };
  /** Bot chooses an obstacle cell. kind 'tree'|'manhole'. returns {r,c,sign} */
  E.botObstacle = function (s, p, board, kind) {
    const rng = s.rng, cells = [];
    for (let r = 0; r < E.BOARD; r++) for (let c = 0; c < E.BOARD; c++) if (E.canObstacle(board, r, c)) cells.push([r, c]);
    const central = cells.filter(([r, c]) => r >= 2 && r <= E.BOARD - 3 && c >= 2 && c <= E.BOARD - 3);
    const edge = cells.filter(([r, c]) => r === 0 || c === 0 || r === E.BOARD - 1 || c === E.BOARD - 1);
    if (kind === 'tree') {
      const pool = central.length ? central : cells;
      const [r, c] = pool[Math.floor(rng() * pool.length)];
      return { r, c, sign: 0 };
    }
    const plus = rng() < 0.5;
    const pool = (plus ? edge : central).length ? (plus ? edge : central) : cells;
    const [r, c] = pool[Math.floor(rng() * pool.length)];
    return { r, c, sign: plus ? 1 : -1 };
  };
  E.applyObstacle = function (board, o, kind) {
    if (kind === 'tree') board[o.r][o.c].tree = true; else board[o.r][o.c].manhole = o.sign;
  };

  /** Bot placement: returns {abs, cut} or null. */
  E.botPlace = function (s, p, board, tile, choices, placed) {
    const rng = s.rng;
    let opts = [{ cells: tile.cells, cut: [] }];
    let cands = E.placements(board, tile.cells).map((abs) => ({ abs, cut: [] }));
    if (!cands.length && choices.c6 === 'defensive') {
      opts = E.cutVariants(tile.cells);
      opts.forEach((v) => E.placements(board, v.cells).forEach((abs) => cands.push({ abs, cut: v.cut })));
    }
    if (!cands.length) return null;
    const partnerAbs = choices.c7 === 'winwin' && placed[choices.partner] ? placed[choices.partner] : null;
    let best = null, bestScore = -Infinity;
    cands.forEach((cand) => {
      let sc = E.manholeSum(board, cand.abs) * 1.5 + rng() * 0.8;
      if (partnerAbs) sc += E.contact(cand.abs, partnerAbs) * 0.6;
      // compactness: hug walls and other tiles so the board doesn't fragment around us
      cand.abs.forEach(([r, c]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
        const R = r + dr, C = c + dc;
        if (R < 0 || C < 0 || R >= E.BOARD || C >= E.BOARD || board[R][C].tile != null || board[R][C].tree) sc += 0.25;
      }));
      if (sc > bestScore) { bestScore = sc; best = cand; }
    });
    return best;
  };
  /** Lay-the-Grass scoring. info[pid] = {tile, choices, abs|null} */
  E.scoreGrass = function (s, board, info) {
    const placedCount = Object.values(info).filter((x) => x.abs).length;
    const lines = [];
    Object.keys(info).map(Number).forEach((pid) => {
      const x = info[pid], ch = x.choices;
      if (x.abs) {
        const base = x.tile.value * (ch.c6 === 'aggressive' ? 2 : 1);
        E.addPoints(s, pid, base, 'Grass tile' + (ch.c6 === 'aggressive' ? ' x2' : ''));
        const mh = E.manholeSum(board, x.abs);
        E.addPoints(s, pid, mh, 'Manholes');
        if (ch.c7 === 'containment' && placedCount <= E.CONTAIN_MAX) E.addPoints(s, pid, 5, 'Containment');
        lines.push({ pid, base, mh });
      } else if (ch.c6 === 'aggressive') {
        E.addPoints(s, pid, -4, 'Aggressive fail');
      }
      if (ch.c7 === 'winwin' && x.abs && info[ch.partner] && info[ch.partner].abs) {
        const e = E.contact(x.abs, info[ch.partner].abs);
        E.addPoints(s, pid, Math.ceil(e / 2), 'Win-win');
        E.addPoints(s, ch.partner, Math.floor(e / 2), 'Win-win (partner)');
      }
    });
    return { placedCount, lines };
  };

  // choice 9
  E.botPay = function (s, p) {
    const pos = E.position(s, p.id), rng = s.rng;
    if (!p.pieces) return 0;
    if (pos >= E.N - 3) return Math.min(p.pieces, rng() < 0.6 ? 2 : 1);
    if (pos >= 3) return rng() < 0.5 ? 1 : 0;
    return rng() < 0.2 ? 1 : 0;
  };

  // ---------------------------------------------- mini game 4: poker
  E.RANKS = '23456789TJQKA';
  E.SUITS = ['♠', '♥', '♦', '♣'];
  E.deck = () => { const d = []; for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) d.push({ r, s }); return d; };
  E.cardLabel = (c) => (c.r === 10 ? '10' : E.RANKS[c.r - 2]) + E.SUITS[c.s];
  E.isRed = (c) => c.s === 1 || c.s === 2;
  E.HAND_NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
  /** Returns [category, ...tiebreakers] for 5 cards (duplicates allowed). */
  E.evalHand = function (cards) {
    const rs = cards.map((c) => c.r).sort((a, b) => b - a);
    const cnt = {}; rs.forEach((r) => { cnt[r] = (cnt[r] || 0) + 1; });
    const groups = Object.keys(cnt).map(Number).sort((a, b) => (cnt[b] - cnt[a]) || (b - a));
    const flush = cards.every((c) => c.s === cards[0].s);
    const uniq = [...new Set(rs)];
    let straightHigh = 0;
    if (uniq.length === 5) {
      if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
      else if (uniq.join() === '14,5,4,3,2') straightHigh = 5;
    }
    const shape = groups.map((g) => cnt[g]);
    if (straightHigh && flush) return [8, straightHigh];
    if (shape[0] >= 4) return [7, ...groups];
    if (shape[0] === 3 && shape[1] === 2) return [6, ...groups];
    if (flush) return [5, ...rs];
    if (straightHigh) return [4, straightHigh];
    if (shape[0] === 3) return [3, ...groups];
    if (shape[0] === 2 && shape[1] === 2) return [2, ...groups];
    if (shape[0] === 2) return [1, ...groups];
    return [0, ...rs];
  };
  E.cmpHand = function (a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; }
    return 0;
  };
  E.setupPoker = function (s) {
    const d = shuffle(E.deck(), s.rng);
    s.grid = d.slice(0, 16);
    s.rest = d.slice(16);
    // bot beliefs: letter index -> believed card or null
    s.beliefs = {};
    s.players.forEach((p) => {
      s.beliefs[p.id] = s.grid.map((c, i) => {
        const x = s.rng();
        if (x < p.memory) return c;
        if (x < p.memory + 0.12) return s.grid[(i + ri(s.rng, 1, 15)) % 16]; // misremembered
        return null;
      });
    });
  };
  /** Cards revealed after a match: every bot now remembers them correctly. */
  E.reveal = function (s, idxs) { Object.keys(s.beliefs).forEach((pid) => { idxs.forEach((i) => { s.beliefs[pid][i] = s.grid[i]; }); }); };
  E.community = (s) => shuffle(s.rest, s.rng).slice(0, 3);
  /** Bot picks 2 letter indexes by its beliefs. */
  E.botPokerPick = function (s, p, comm) {
    const bel = s.beliefs[p.id];
    let best = null, bestV = null;
    for (let i = 0; i < 16; i++) for (let j = i + 1; j < 16; j++) {
      const a = bel[i], b = bel[j];
      const ca = a || { r: 4, s: 9 }, cb = b || { r: 4, s: 8 }; // unknown = weak placeholder
      let v = E.evalHand(comm.concat([ca, cb]));
      v = v.concat([s.rng()]);
      if (!best || E.cmpHand(v, bestV) > 0) { best = [i, j]; bestV = v; }
    }
    return best;
  };
  /** Returns {winner, loser, ha, hb}. Ties go to the defender. */
  E.pokerMatch = function (s, active, defender, comm, pickA, pickD) {
    const ha = E.evalHand(comm.concat(pickA.map((i) => s.grid[i])));
    const hd = E.evalHand(comm.concat(pickD.map((i) => s.grid[i])));
    const d = E.cmpHand(ha, hd);
    return d > 0 ? { winner: active, loser: defender, ha, hd } : { winner: defender, loser: active, ha, hd };
  };

  // choice 10 + ladder
  E.botChoice10 = function (s, p) {
    const pos = E.position(s, p.id);
    return s.rng() < (pos >= E.N - 3 ? 0.6 : 0.35) ? 'nomination' : 'ladder';
  };
  E.newLadder = function (s, elims, mode) {
    return { order: E.standings(s), spent: new Set(), k: elims, mode, matches: 0 };
  };
  /** Next active player: an unspent player in the danger zone (lowest first), or null. */
  E.nextActive = function (L) {
    for (let pos = E.N - 1; pos >= E.N - L.k; pos--) if (!L.spent.has(L.order[pos])) return L.order[pos];
    return null;
  };
  E.botNominate = function (s, L, active) {
    const pos = L.order.indexOf(active);
    const safe = E.N - L.k - 1; // highest index outside danger
    return pos > safe ? L.order[safe] : L.order[pos - 1];
  };
  E.botStop = function (L, active) { return L.order.indexOf(active) < E.N - L.k; };
  E.swap = function (L, a, b) {
    const i = L.order.indexOf(a), j = L.order.indexOf(b);
    L.order[i] = b; L.order[j] = a;
  };
  /** Resolve one match result in the ladder. Returns 'continue' or 'end' (streak over). */
  E.applyLadder = function (s, L, active, defender, winner) {
    L.matches++;
    if (winner === active) {
      E.swap(L, active, defender);
      L.spent.add(defender);
      if (L.order.indexOf(active) === 0) { L.spent.add(active); return 'end'; }
      return 'continue';
    }
    L.spent.add(active);
    if (L.mode === 'nomination') {
      E.addPieces(s, defender, 1, 'Defended a nomination');
      const i = L.order.indexOf(active);
      if (i < E.N - 1) E.swap(L, active, L.order[i + 1]);
    }
    return 'end';
  };
  E.finish = function (s, L) {
    const out = L.order.slice(E.N - L.k);
    s.players.forEach((p) => {
      p.eliminated = out.includes(p.id);
      if (!p.eliminated && p.c.c1 === 'bonus') E.addPieces(s, p.id, 1, 'Bonus');
      if (p.eliminated && p.c.c1 === 'insurance') E.addPieces(s, p.id, 2, 'Insurance');
    });
    return out;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  if (typeof window !== 'undefined') window.EitherOrEngine = E;
})(typeof window !== 'undefined' ? window : globalThis);
