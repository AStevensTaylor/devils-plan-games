/*
 * Flags Around the World — pure engine (no DOM).
 * Flag artwork is described as simple shapes in a 30 x 20 box; game.js turns them into SVG.
 */
(function () {
  'use strict';

  const W = 30, H = 20;
  const C = {
    R: '#d52b1e', W: '#ffffff', B: '#0039a6', N: '#002868', LB: '#6cace4', G: '#009a49',
    DG: '#01411c', Y: '#fcd116', K: '#111111', O: '#ff8200', M: '#9e3039', AQ: '#00abc9',
  };

  // ---------- shape helpers ----------
  const rect = (x, y, w, h, f) => ({ t: 'rect', x, y, w, h, f });
  const circle = (cx, cy, r, f) => ({ t: 'circle', cx, cy, r, f });
  const poly = (p, f) => ({ t: 'poly', p, f });
  function star(cx, cy, r, f) {
    const p = [];
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.4 : r;
      const a = -Math.PI / 2 + i * Math.PI / 5;
      p.push([+(cx + rr * Math.cos(a)).toFixed(2), +(cy + rr * Math.sin(a)).toFixed(2)]);
    }
    return poly(p, f);
  }
  function hs(colors, weights) { // horizontal stripes
    const w = weights || colors.map(() => 1);
    const tot = w.reduce((a, b) => a + b, 0);
    let y = 0;
    return colors.map((c, i) => { const hh = H * w[i] / tot; const r = rect(0, +y.toFixed(3), W, +(hh + 0.02).toFixed(3), c); y += hh; return r; });
  }
  function vs(colors, weights) { // vertical stripes
    const w = weights || colors.map(() => 1);
    const tot = w.reduce((a, b) => a + b, 0);
    let x = 0;
    return colors.map((c, i) => { const ww = W * w[i] / tot; const r = rect(+x.toFixed(3), 0, +(ww + 0.02).toFixed(3), H, c); x += ww; return r; });
  }
  function nordic(bg, cross, inner) {
    const s = [rect(0, 0, W, H, bg), rect(9, 0, 4, H, cross), rect(0, 8, W, 4, cross)];
    if (inner) s.push(rect(10, 0, 2, H, inner), rect(0, 9, W, 2, inner));
    return s;
  }

  // group = visual family; decoys are drawn from the same families as the shown flags.
  const FLAGS = [
    // vertical tricolours
    { id: 'fr', name: 'France', group: 'vtri', shapes: vs([C.B, C.W, C.R]) },
    { id: 'it', name: 'Italy', group: 'vtri', shapes: vs([C.G, C.W, C.R]) },
    { id: 'ie', name: 'Ireland', group: 'vtri', shapes: vs([C.G, C.W, C.O]) },
    { id: 'ci', name: "Côte d'Ivoire", group: 'vtri', shapes: vs([C.O, C.W, C.G]) },
    { id: 'be', name: 'Belgium', group: 'vtri', shapes: vs([C.K, C.Y, C.R]) },
    { id: 'ro', name: 'Romania', group: 'vtri', shapes: vs([C.N, C.Y, C.R]) },
    { id: 'ml', name: 'Mali', group: 'vtri', shapes: vs([C.G, C.Y, C.R]) },
    { id: 'gn', name: 'Guinea', group: 'vtri', shapes: vs([C.R, C.Y, C.G]) },
    { id: 'ng', name: 'Nigeria', group: 'vtri', shapes: vs([C.G, C.W, C.G]) },
    { id: 'pe', name: 'Peru', group: 'vtri', shapes: vs([C.R, C.W, C.R]) },
    { id: 'cm', name: 'Cameroon', group: 'vstar', shapes: vs([C.G, C.R, C.Y]).concat([star(15, 10, 3.2, C.Y)]) },
    { id: 'sn', name: 'Senegal', group: 'vstar', shapes: vs([C.G, C.Y, C.R]).concat([star(15, 10, 3.2, C.G)]) },
    // horizontal stripes
    { id: 'de', name: 'Germany', group: 'htri', shapes: hs([C.K, C.R, C.Y]) },
    { id: 'nl', name: 'Netherlands', group: 'htri', shapes: hs([C.R, C.W, C.B]) },
    { id: 'ru', name: 'Russia', group: 'htri', shapes: hs([C.W, C.B, C.R]) },
    { id: 'lu', name: 'Luxembourg', group: 'htri', shapes: hs([C.R, C.W, C.LB]) },
    { id: 'hu', name: 'Hungary', group: 'htri', shapes: hs([C.R, C.W, C.G]) },
    { id: 'bg', name: 'Bulgaria', group: 'htri', shapes: hs([C.W, C.G, C.R]) },
    { id: 'lt', name: 'Lithuania', group: 'htri', shapes: hs([C.Y, C.G, C.R]) },
    { id: 'bo', name: 'Bolivia', group: 'htri', shapes: hs([C.R, C.Y, C.G]) },
    { id: 'ee', name: 'Estonia', group: 'htri', shapes: hs([C.B, C.K, C.W]) },
    { id: 'ga', name: 'Gabon', group: 'htri', shapes: hs([C.G, C.Y, C.B]) },
    { id: 'sl', name: 'Sierra Leone', group: 'htri', shapes: hs([C.G, C.W, C.B]) },
    { id: 'ye', name: 'Yemen', group: 'htri', shapes: hs([C.R, C.W, C.K]) },
    { id: 'am', name: 'Armenia', group: 'htri', shapes: hs([C.R, C.B, C.O]) },
    { id: 'at', name: 'Austria', group: 'htri', shapes: hs([C.R, C.W, C.R]) },
    { id: 'lv', name: 'Latvia', group: 'htri', shapes: hs([C.M, C.W, C.M], [2, 1, 2]) },
    { id: 'co', name: 'Colombia', group: 'hmulti', shapes: hs([C.Y, C.B, C.R], [2, 1, 1]) },
    { id: 'ua', name: 'Ukraine', group: 'hbi', shapes: hs([C.B, C.Y]) },
    { id: 'pl', name: 'Poland', group: 'hbi', shapes: hs([C.W, C.R]) },
    { id: 'id', name: 'Indonesia', group: 'hbi', shapes: hs([C.R, C.W]) },
    { id: 'th', name: 'Thailand', group: 'hmulti', shapes: hs([C.R, C.W, C.N, C.W, C.R], [1, 1, 2, 1, 1]) },
    { id: 'cr', name: 'Costa Rica', group: 'hmulti', shapes: hs([C.N, C.W, C.R, C.W, C.N], [1, 1, 2, 1, 1]) },
    { id: 'mu', name: 'Mauritius', group: 'hmulti', shapes: hs([C.R, C.B, C.Y, C.G]) },
    { id: 'la', name: 'Laos', group: 'hmulti', shapes: hs([C.R, C.N, C.R], [1, 2, 1]).concat([circle(15, 10, 4, C.W)]) },
    { id: 'gh', name: 'Ghana', group: 'hstar', shapes: hs([C.R, C.Y, C.G]).concat([star(15, 10, 3.2, C.K)]) },
    { id: 'bf', name: 'Burkina Faso', group: 'hstar', shapes: hs([C.R, C.G]).concat([star(15, 10, 3.2, C.Y)]) },
    { id: 'et', name: 'Ethiopia', group: 'hstar', shapes: hs([C.G, C.Y, C.R]).concat([circle(15, 10, 4.5, C.B), star(15, 10.3, 3.4, C.Y)]) },
    // discs and stars on a field
    { id: 'jp', name: 'Japan', group: 'disc', shapes: [rect(0, 0, W, H, C.W), circle(15, 10, 6, '#bc002d')] },
    { id: 'bd', name: 'Bangladesh', group: 'disc', shapes: [rect(0, 0, W, H, '#006a4e'), circle(13.5, 10, 6, '#f42a41')] },
    { id: 'pw', name: 'Palau', group: 'disc', shapes: [rect(0, 0, W, H, C.LB), circle(13, 10, 6, C.Y)] },
    { id: 'vn', name: 'Vietnam', group: 'fstar', shapes: [rect(0, 0, W, H, '#da251d'), star(15, 10.5, 6.5, '#ffff00')] },
    { id: 'so', name: 'Somalia', group: 'fstar', shapes: [rect(0, 0, W, H, '#4189dd'), star(15, 10.5, 6.5, C.W)] },
    { id: 'cn', name: 'China', group: 'fstar', shapes: [rect(0, 0, W, H, '#de2910'), star(5, 5, 3, '#ffde00'), star(10, 2, 1, '#ffde00'), star(12, 4, 1, '#ffde00'), star(12, 7, 1, '#ffde00'), star(10, 9, 1, '#ffde00')] },
    { id: 'tr', name: 'Türkiye', group: 'fstar', shapes: [rect(0, 0, W, H, '#e30a17'), circle(11, 10, 5, C.W), circle(12.3, 10, 4, '#e30a17'), star(17.3, 10, 2.4, C.W)] },
    // Nordic crosses
    { id: 'dk', name: 'Denmark', group: 'nordic', shapes: nordic('#c8102e', C.W) },
    { id: 'se', name: 'Sweden', group: 'nordic', shapes: nordic('#006aa7', '#fecc00') },
    { id: 'no', name: 'Norway', group: 'nordic', shapes: nordic('#ba0c2f', C.W, C.N) },
    { id: 'fi', name: 'Finland', group: 'nordic', shapes: nordic(C.W, '#003580') },
    { id: 'is', name: 'Iceland', group: 'nordic', shapes: nordic('#02529c', C.W, '#dc1e35') },
    { id: 'ch', name: 'Switzerland', group: 'nordic', shapes: [rect(0, 0, W, H, '#da291c'), rect(13, 4, 4, 12, C.W), rect(9, 8, 12, 4, C.W)] },
    // hoist triangles / bands
    { id: 'cz', name: 'Czechia', group: 'hoist', shapes: hs([C.W, '#d7141a']).concat([poly([[0, 0], [15, 10], [0, 20]], '#11457e')]) },
    { id: 'ph', name: 'Philippines', group: 'hoist', shapes: hs([C.B, '#ce1126']).concat([poly([[0, 0], [17, 10], [0, 20]], C.W), circle(5.5, 10, 2, C.Y)]) },
    { id: 'bs', name: 'Bahamas', group: 'hoist', shapes: hs([C.AQ, C.Y, C.AQ]).concat([poly([[0, 0], [13, 10], [0, 20]], C.K)]) },
    { id: 'bj', name: 'Benin', group: 'band', shapes: hs([C.Y, C.R]).concat([rect(0, 0, 12, H, C.G)]) },
    { id: 'mg', name: 'Madagascar', group: 'band', shapes: hs([C.R, C.G]).concat([rect(0, 0, 10, H, C.W)]) },
    { id: 'ae', name: 'UAE', group: 'band', shapes: hs([C.G, C.W, C.K]).concat([rect(0, 0, 8, H, C.R)]) },
    { id: 'pk', name: 'Pakistan', group: 'band', shapes: [rect(0, 0, W, H, C.DG), rect(0, 0, 7.5, H, C.W), circle(19, 10, 5.5, C.W), circle(20.5, 8.8, 4.8, C.DG), star(21.5, 7.5, 1.6, C.W)] },
    // quartered / misc
    { id: 'cl', name: 'Chile', group: 'canton', shapes: hs([C.W, '#d52b1e']).concat([rect(0, 0, 10, 10, '#0039a6'), star(5, 5, 2.8, C.W)]) },
    { id: 'pa', name: 'Panama', group: 'canton', shapes: [rect(0, 0, W, H, C.W), rect(15, 0, 15, 10, '#da121a'), rect(0, 10, 15, 10, '#072357'), star(7.5, 5, 2.5, '#072357'), star(22.5, 15, 2.5, '#da121a')] },
    { id: 'jm', name: 'Jamaica', group: 'canton', shapes: [rect(0, 0, W, H, '#009b3a'), poly([[0, 0], [15, 10], [0, 20]], C.K), poly([[30, 0], [15, 10], [30, 20]], C.K), poly([[0, 0], [3, 0], [30, 18], [30, 20], [27, 20], [0, 2]], '#fed100'), poly([[30, 0], [27, 0], [0, 18], [0, 20], [3, 20], [30, 2]], '#fed100')] },
  ];
  const BY_ID = {};
  FLAGS.forEach((f) => { BY_ID[f.id] = f; });

  const SEQ_LEN = 10, TARGETS = 5, GRID = 25, PASSES = 3, SHOW_MS = 1000, MARK_SECONDS = 120, ROUNDS = 3, MAX_TIEBREAKS = 3;

  function shuffle(arr, rng) {
    const a = arr.slice(); const r = rng || Math.random;
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /** Build one round: a 10-flag sequence, 5 of them hidden in a 25-flag grid with 20 unseen decoys. */
  function makeRound(rng) {
    rng = rng || Math.random;
    const all = shuffle(FLAGS.map((f) => f.id), rng);
    const seq = all.slice(0, SEQ_LEN);
    const targets = shuffle(seq, rng).slice(0, TARGETS);
    const pool = all.slice(SEQ_LEN);
    // Decoys: first lookalikes (same family as any sequence flag), then fill randomly.
    const groups = new Set(seq.map((id) => BY_ID[id].group));
    const look = shuffle(pool.filter((id) => groups.has(BY_ID[id].group)), rng);
    const rest = shuffle(pool.filter((id) => !groups.has(BY_ID[id].group)), rng);
    const nLook = Math.min(look.length, 14);
    const decoys = look.slice(0, nLook).concat(rest).concat(look.slice(nLook)).slice(0, GRID - TARGETS);
    const grid = shuffle(targets.concat(decoys), rng);
    return { seq, targets, grid };
  }

  /** picks: array of flag ids (max 5, must be in grid, unique). */
  function validPicks(round, picks) {
    if (!Array.isArray(picks) || picks.length > TARGETS) return false;
    if (new Set(picks).size !== picks.length) return false;
    return picks.every((p) => round.grid.includes(p));
  }
  function score(round, picks) {
    return picks.filter((p) => round.targets.includes(p)).length;
  }

  /**
   * Bot memory model. skill ~0.45-0.85 = chance to firmly remember a target.
   * Lookalike decoys in the grid make recall shakier; misremembered slots are filled
   * by "false memories" biased toward flags resembling something in the sequence.
   */
  function botPicks(round, skill, rng) {
    rng = rng || Math.random;
    const picks = [];
    const seqGroups = {};
    round.seq.forEach((id) => { const g = BY_ID[id].group; seqGroups[g] = (seqGroups[g] || 0) + 1; });
    for (const t of round.targets) {
      const g = BY_ID[t].group;
      const lookalikes = round.grid.filter((id) => id !== t && BY_ID[id].group === g).length;
      const p = Math.max(0.15, skill - 0.06 * Math.min(lookalikes, 4));
      if (rng() < p) picks.push(t);
    }
    // Fill the remaining slots (bots always use all 5: wrong picks cost nothing).
    while (picks.length < TARGETS) {
      const cand = round.grid.filter((id) => !picks.includes(id));
      const weights = cand.map((id) => {
        const g = BY_ID[id].group;
        const isT = round.targets.includes(id);
        return (isT ? 1.6 : 1) * (1 + 1.5 * (seqGroups[g] || 0));
      });
      const tot = weights.reduce((a, b) => a + b, 0);
      let x = rng() * tot, k = 0;
      while (k < cand.length - 1 && x >= weights[k]) { x -= weights[k]; k++; }
      picks.push(cand[k]);
    }
    return picks;
  }

  /** ids of players with the lowest total. */
  function lowest(totals, ids) {
    const min = Math.min(...ids.map((i) => totals[i]));
    return ids.filter((i) => totals[i] === min);
  }

  function botSkills(n, rng) {
    rng = rng || Math.random;
    return Array.from({ length: n }, () => +(0.45 + rng() * 0.35).toFixed(2));
  }

  const API = {
    W, H, FLAGS, BY_ID, SEQ_LEN, TARGETS, GRID, PASSES, SHOW_MS, MARK_SECONDS, ROUNDS, MAX_TIEBREAKS,
    shuffle, makeRound, validPicks, score, botPicks, lowest, botSkills,
  };
  if (typeof window !== 'undefined') window.FlagsEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})();
