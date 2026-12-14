/*
 * Fragments of Memory: pure game logic + bot AI (no DOM).
 * Works in the browser (window.FragmentsEngine) and in Node (module.exports).
 */
(function () {
  'use strict';

  const DIFFS = {
    easy:   { key: 'easy',   label: 'Easy',   rooms: 4, cols: 2, study: 75, skill: [0.86, 1.0], answerTime: 30 },
    normal: { key: 'normal', label: 'Normal', rooms: 6, cols: 3, study: 60, skill: [0.8, 0.97], answerTime: 30 },
    hard:   { key: 'hard',   label: 'Hard',   rooms: 9, cols: 3, study: 50, skill: [0.72, 0.93], answerTime: 25 },
  };
  const NUM_QUESTIONS = 10;

  const COLORS = [
    { name: 'Red', hex: '#e0303f' },
    { name: 'Blue', hex: '#3f7fe0' },
    { name: 'Green', hex: '#3fae6a' },
    { name: 'Yellow', hex: '#e8c23a' },
    { name: 'Purple', hex: '#9b5fe0' },
    { name: 'White', hex: '#f4f1ea' },
  ];
  const PATIENTS = [
    { name: 'Grandpa', emoji: '👴' },
    { name: 'Grandma', emoji: '👵' },
    { name: 'Man', emoji: '👨' },
    { name: 'Woman', emoji: '👩' },
    { name: 'Boy', emoji: '👦' },
    { name: 'Girl', emoji: '👧' },
  ];
  const ITEMS = [
    { name: 'Flowers', emoji: '💐' },
    { name: 'Apple', emoji: '🍎' },
    { name: 'Book', emoji: '📕' },
    { name: 'Coffee', emoji: '☕' },
    { name: 'Teddy bear', emoji: '🧸' },
    { name: 'Pills', emoji: '💊' },
    { name: 'Balloon', emoji: '🎈' },
    { name: 'Banana', emoji: '🍌' },
    { name: 'Phone', emoji: '📱' },
    { name: 'Glasses', emoji: '👓' },
    { name: 'Gift box', emoji: '🎁' },
    { name: 'Water', emoji: '🥤' },
  ];

  // How hard each question type is to recall (0 easy .. 1 very hard); drives bot memory.
  const TYPE_HARDNESS = {
    color: 0.3, item: 0.3, patient: 0.4, roomOfItem: 0.5, monitor: 0.9, ivCount: 0.6,
    clock: 0.5, nurses: 0.3, wheelchairs: 0.4, colorCount: 0.6, itemColor: 0.6,
  };
  const TYPE_CAP = { color: 2, item: 2, patient: 2, roomOfItem: 2, monitor: 1, ivCount: 1, clock: 1, nurses: 1, wheelchairs: 1, colorCount: 1, itemColor: 2 };

  // ---------- helpers ----------
  const randInt = (rng, a, b) => Math.floor(rng() * (b - a + 1)) + a;
  const shuffle = (rng, arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function fmtTime(h, m) { return h + ':' + String(m).padStart(2, '0'); }

  // Build a question with 4 distinct options; correct is a {label, key}; pool = other candidates.
  function mkQ(rng, type, text, correct, pool, extra, ordered) {
    const seen = new Set([correct.key]);
    const others = [];
    for (const o of (ordered ? pool : shuffle(rng, pool))) {
      if (seen.has(o.key)) continue;
      seen.add(o.key); others.push(o);
      if (others.length === 3) break;
    }
    if (others.length < 3) return null;
    const options = shuffle(rng, [correct].concat(others));
    return Object.assign({ type, text, options, answer: options.findIndex((o) => o.key === correct.key), hardness: TYPE_HARDNESS[type] }, extra || {});
  }
  const numOpt = (n) => ({ key: 'n' + n, label: String(n) });

  // ---------- scene ----------
  function generateScene(diffKey, rng) {
    const d = DIFFS[diffKey];
    const start = randInt(rng, 1, 7) * 100 + randInt(rng, 1, 5);
    // Room numbers ascend along the corridor but skip a few numbers.
    const nums = []; let n = start;
    for (let i = 0; i < d.rooms; i++) { nums.push(n); n += randInt(rng, 1, 3); }
    const items = shuffle(rng, ITEMS.map((_, i) => i)).slice(0, d.rooms);
    const monitors = new Set();
    const rooms = nums.map((num, i) => {
      let mv; do { mv = randInt(rng, 55, 125); } while (monitors.has(mv)); monitors.add(mv);
      return {
        num, row: Math.floor(i / d.cols), col: i % d.cols,
        patient: randInt(rng, 0, PATIENTS.length - 1),
        color: randInt(rng, 0, COLORS.length - 1),
        item: items[i],
        monitor: mv,
        iv: rng() < 0.5,
      };
    });
    const hall = {
      clockH: randInt(rng, 1, 12), clockM: pick(rng, [0, 15, 30, 45]),
      nurses: randInt(rng, 1, 5), wheelchairs: randInt(rng, 0, 4),
    };
    return { diff: diffKey, cols: d.cols, rooms, hall };
  }

  // ---------- questions ----------
  function candidateQuestions(scene, rng) {
    const R = scene.rooms, H = scene.hall, out = [];
    const colorOpt = (c) => ({ key: 'c' + c, label: COLORS[c].name, color: COLORS[c].hex });
    const itemOpt = (i) => ({ key: 'i' + i, label: ITEMS[i].emoji + ' ' + ITEMS[i].name });
    const patOpt = (p) => ({ key: 'p' + p, label: PATIENTS[p].emoji + ' ' + PATIENTS[p].name });
    const roomOpt = (r) => ({ key: 'r' + r, label: 'Room ' + r });
    const allColors = COLORS.map((_, i) => colorOpt(i));
    const allItems = ITEMS.map((_, i) => itemOpt(i));
    const allPats = PATIENTS.map((_, i) => patOpt(i));
    // Room-number distractors: other real rooms plus a few plausible fakes.
    const realNums = R.map((r) => r.num);
    const fakeNums = []; for (let k = 1; k <= 4; k++) { fakeNums.push(realNums[realNums.length - 1] + k); if (realNums[0] - k > 0) fakeNums.push(realNums[0] - k); }
    for (const r of R) {
      out.push(mkQ(rng, 'color', 'What color was the blanket in Room ' + r.num + '?', colorOpt(r.color), allColors));
      // Prefer items that were actually in the scene as distractors (harder).
      const sceneItems = R.filter((x) => x !== r).map((x) => itemOpt(x.item));
      // Two scene items, then anything (so the third option may be a never-seen item).
      out.push(mkQ(rng, 'item', 'What was on the bedside table in Room ' + r.num + '?', itemOpt(r.item), shuffle(rng, sceneItems).slice(0, 2).concat(shuffle(rng, allItems)), null, true));
      out.push(mkQ(rng, 'patient', 'Who was the patient in Room ' + r.num + '?', patOpt(r.patient), allPats));
      out.push(mkQ(rng, 'roomOfItem', 'Which room had the ' + ITEMS[r.item].emoji + ' ' + ITEMS[r.item].name.toLowerCase() + '?', roomOpt(r.num), realNums.filter((x) => x !== r.num).map(roomOpt).concat(fakeNums.map(roomOpt))));
      const near = []; for (let k = -12; k <= 12; k += 3) if (k) near.push(r.monitor + k);
      out.push(mkQ(rng, 'monitor', 'What heart rate did the monitor show in Room ' + r.num + '?', numOpt(r.monitor), shuffle(rng, R.filter((x) => x !== r).map((x) => numOpt(x.monitor))).slice(0, 1).concat(shuffle(rng, near).map(numOpt)), null, true));
      out.push(mkQ(rng, 'itemColor', 'In the room with the ' + ITEMS[r.item].emoji + ' ' + ITEMS[r.item].name.toLowerCase() + ', what color was the blanket?', colorOpt(r.color), allColors));
    }
    const ivs = R.filter((r) => r.iv).length;
    const countPool = (max) => { const a = []; for (let k = 0; k <= max; k++) a.push(numOpt(k)); return a; };
    out.push(mkQ(rng, 'ivCount', 'How many rooms had an IV drip stand 💧?', numOpt(ivs), countPool(Math.max(R.length, 4))));
    const times = [];
    for (const dm of [-30, -15, 15, 30, 60, -60, 120]) {
      let tot = (H.clockH % 12) * 60 + H.clockM + dm; tot = ((tot % 720) + 720) % 720;
      const hh = Math.floor(tot / 60) || 12, mm = tot % 60;
      times.push({ key: 't' + hh + ':' + mm, label: fmtTime(hh, mm) });
    }
    out.push(mkQ(rng, 'clock', 'What time did the hallway clock show?', { key: 't' + H.clockH + ':' + H.clockM, label: fmtTime(H.clockH, H.clockM) }, times));
    out.push(mkQ(rng, 'nurses', 'How many nurses were standing in the hallway?', numOpt(H.nurses), countPool(6)));
    out.push(mkQ(rng, 'wheelchairs', 'How many wheelchairs were parked in the hallway?', numOpt(H.wheelchairs), countPool(5)));
    const c = pick(rng, R).color;
    const cc = R.filter((r) => r.color === c).length;
    out.push(mkQ(rng, 'colorCount', 'How many rooms had a ' + COLORS[c].name.toLowerCase() + ' blanket?', numOpt(cc), countPool(Math.max(R.length, 4))));
    return out.filter(Boolean);
  }

  function generateQuestions(scene, rng, n) {
    n = n || NUM_QUESTIONS;
    const cands = shuffle(rng, candidateQuestions(scene, rng));
    const used = {}, chosen = [], subjects = new Set();
    for (const q of cands) {
      if ((used[q.type] || 0) >= TYPE_CAP[q.type]) continue;
      if (subjects.has(q.text)) continue;
      used[q.type] = (used[q.type] || 0) + 1; subjects.add(q.text); chosen.push(q);
      if (chosen.length === n) break;
    }
    // Fallback (tiny scenes): relax the caps.
    for (const q of cands) { if (chosen.length >= n) break; if (!subjects.has(q.text)) { subjects.add(q.text); chosen.push(q); } }
    // Start with easier questions, end with harder ones (show-like escalation), with a bit of noise.
    const keyed = chosen.map((q) => ({ q, k: q.hardness + rng() * 0.5 }));
    keyed.sort((a, b) => a.k - b.k);
    return keyed.map((x, i) => Object.assign(x.q, { id: i }));
  }

  // ---------- memory model ----------
  // What a player "remembers" for a question: a chosen option and a confidence 0..1.
  function recall(skill, q, rng) {
    const pKnow = clamp(skill * (1 - 0.35 * q.hardness), 0.05, 0.98);
    if (rng() < pKnow) return { choice: q.answer, conf: 0.62 + rng() * 0.38 };
    const wrong = [0, 1, 2, 3].filter((i) => i !== q.answer);
    const guess = rng() < 0.25 ? q.answer : pick(rng, wrong);
    // Some false memories feel certain.
    const conf = rng() < 0.1 ? 0.6 + rng() * 0.3 : rng() * 0.6;
    return { choice: guess, conf };
  }

  // ---------- game ----------
  function newGame(opts) {
    opts = opts || {};
    const rng = opts.rng || Math.random;
    const diff = DIFFS[opts.difficulty] ? opts.difficulty : 'normal';
    const d = DIFFS[diff];
    const names = opts.names || ['Bot A', 'Bot B', 'Bot C'];
    const scene = generateScene(diff, rng);
    const questions = generateQuestions(scene, rng, NUM_QUESTIONS);
    const players = [{ id: 0, name: 'You', human: true, out: false, answered: 0 }];
    names.forEach((nm, i) => {
      const skill = d.skill[0] + rng() * (d.skill[1] - d.skill[0]);
      // Self-assessment: noisy 1..5 stars.
      const rating = clamp(Math.round(1 + ((skill - d.skill[0]) / (d.skill[1] - d.skill[0])) * 4 + (rng() * 2 - 1) * 1.2), 1, 5);
      const memory = questions.map((q) => recall(skill, q, rng));
      players.push({ id: i + 1, name: nm, human: false, out: false, answered: 0, skill, rating, memory });
    });
    return {
      diff, scene, questions, players,
      order: players.map((p) => p.id),
      seat: 0, q: 0, status: 'study', history: [], wrongChoice: null,
    };
  }

  function setOrder(state, order) {
    if (state.status !== 'study' && state.status !== 'order') throw new Error('order locked');
    const ids = state.players.map((p) => p.id).sort();
    const o = order.slice().sort();
    if (o.length !== ids.length || o.some((v, i) => v !== ids[i])) throw new Error('bad order');
    state.order = order.slice();
    state.status = 'quiz'; state.seat = 0; state.q = 0;
    return state;
  }

  function suggestOrder(state) {
    // Bots: highest self-rating first; the human slots in by their own estimate (used by sims).
    return state.players.slice().sort((a, b) => (b.rating || 3) - (a.rating || 3)).map((p) => p.id);
  }

  function seatPlayer(state) { return state.players[state.order[state.seat]]; }
  function playersBehind(state) { return state.order.length - 1 - state.seat; }
  function canPass(state) { return state.status === 'quiz' && playersBehind(state) > 0; }
  function currentQuestion(state) { return state.questions[state.q]; }

  function answer(state, choice) {
    if (state.status !== 'quiz') throw new Error('not in quiz');
    if (!(choice >= 0 && choice < 4)) throw new Error('bad choice');
    const p = seatPlayer(state), q = currentQuestion(state);
    const correct = choice === q.answer;
    state.history.push({ kind: 'answer', player: p.id, q: state.q, choice, correct });
    if (!correct) { state.status = 'lost'; state.wrongChoice = choice; return { correct, done: true }; }
    p.answered++;
    state.q++;
    if (state.q >= state.questions.length) { state.status = 'won'; return { correct, done: true }; }
    return { correct, done: false };
  }

  function pass(state) {
    if (!canPass(state)) throw new Error('cannot pass');
    const p = seatPlayer(state);
    p.out = true;
    state.history.push({ kind: 'pass', player: p.id, q: state.q });
    state.seat++;
    return { next: seatPlayer(state) };
  }

  // Human timed out: pass if allowed, otherwise it's a failed answer.
  function timeout(state) {
    if (canPass(state)) return Object.assign({ passed: true }, pass(state));
    const p = seatPlayer(state);
    state.history.push({ kind: 'timeout', player: p.id, q: state.q });
    state.status = 'lost'; state.wrongChoice = null;
    return { passed: false, done: true };
  }

  // Bot decision for the current seat holder.
  function botDecide(state) {
    const p = seatPlayer(state);
    const mem = p.memory[state.q];
    const behind = playersBehind(state);
    if (behind === 0) return { type: 'answer', choice: mem.choice, conf: mem.conf };
    // Willingness to hand over rises with the number of teammates behind and how much is left;
    // but a bot that passes is gone for good, so moderately confident bots keep going.
    const left = state.questions.length - state.q;
    const T = 0.55 + 0.05 * Math.min(behind, 3) + (left <= 2 ? -0.05 : 0);
    if (mem.conf >= T) return { type: 'answer', choice: mem.choice, conf: mem.conf };
    return { type: 'pass', conf: mem.conf };
  }

  function invariants(state) {
    const errs = [];
    const okStatus = ['study', 'order', 'quiz', 'won', 'lost'];
    if (!okStatus.includes(state.status)) errs.push('bad status');
    if (state.questions.length !== NUM_QUESTIONS) errs.push('question count ' + state.questions.length);
    state.questions.forEach((q, i) => {
      if (q.options.length !== 4) errs.push('q' + i + ' options');
      if (new Set(q.options.map((o) => o.key)).size !== 4) errs.push('q' + i + ' dup options');
      if (new Set(q.options.map((o) => o.label)).size !== 4) errs.push('q' + i + ' dup labels');
      if (!(q.answer >= 0 && q.answer < 4)) errs.push('q' + i + ' answer idx');
    });
    if (new Set(state.questions.map((q) => q.text)).size !== state.questions.length) errs.push('dup question');
    const answered = state.players.reduce((s, p) => s + p.answered, 0);
    if (answered !== state.q) errs.push('answered sum ' + answered + ' != ' + state.q);
    const outs = state.players.filter((p) => p.out).length;
    if (state.status !== 'study' && outs !== state.seat) errs.push('outs ' + outs + ' != seat ' + state.seat);
    if (state.seat > state.order.length - 1) errs.push('seat overflow');
    if (state.status === 'won' && state.q !== NUM_QUESTIONS) errs.push('won early');
    if (state.q > NUM_QUESTIONS) errs.push('q overflow');
    return errs;
  }

  // Ground truth for checking question answers against the scene (used by sims).
  function verifyQuestion(scene, q) {
    const opt = q.options[q.answer];
    const R = scene.rooms, H = scene.hall;
    const m = q.text.match(/Room (\d+)/);
    const room = m ? R.find((r) => r.num === +m[1]) : null;
    const byItem = R.find((r) => q.text.includes(ITEMS[r.item].emoji + ' '));
    switch (q.type) {
      case 'color': return opt.key === 'c' + room.color;
      case 'item': return opt.key === 'i' + room.item;
      case 'patient': return opt.key === 'p' + room.patient;
      case 'monitor': return opt.key === 'n' + room.monitor;
      case 'roomOfItem': return opt.key === 'r' + byItem.num;
      case 'itemColor': return opt.key === 'c' + byItem.color;
      case 'ivCount': return opt.key === 'n' + R.filter((r) => r.iv).length;
      case 'clock': return opt.key === 't' + H.clockH + ':' + H.clockM;
      case 'nurses': return opt.key === 'n' + H.nurses;
      case 'wheelchairs': return opt.key === 'n' + H.wheelchairs;
      case 'colorCount': {
        const c = COLORS.findIndex((x) => q.text.includes(' ' + x.name.toLowerCase() + ' blanket'));
        return opt.key === 'n' + R.filter((r) => r.color === c).length;
      }
    }
    return false;
  }

  const api = {
    DIFFS, NUM_QUESTIONS, COLORS, PATIENTS, ITEMS,
    generateScene, generateQuestions, recall, newGame, setOrder, suggestOrder,
    seatPlayer, playersBehind, canPass, currentQuestion, answer, pass, timeout, botDecide,
    invariants, verifyQuestion, fmtTime,
  };
  if (typeof window !== 'undefined') window.FragmentsEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
