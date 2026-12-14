/*
 * dp.js — shared runtime for every game. Classic script (no modules) so pages work from file:// too.
 * Exposes window.DP. Games must NOT modify this file; they build on top of it.
 *
 * Typical game.js:
 *   const app = DP.mount({ id: 's1-virus-game', rules: `<p>…</p>` });
 *   // app.main is the container element; render into it.
 *   DP.showResult({ win: true, title: 'You win', text: '…', onAgain: start });
 */
(function () {
  'use strict';

  const DP = {};

  // ---------- DOM ----------
  /** h('div', {class:'x', onclick: fn, style: {...}}, child1, 'text', [child2]) */
  DP.h = function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class' || k === 'className') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    children.forEach(add);
    return el;
  };
  DP.clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  DP.$ = (sel, root) => (root || document).querySelector(sel);
  DP.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Random / timing ----------
  DP.randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min; // inclusive
  DP.pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  DP.shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  DP.range = (n, start = 0) => Array.from({ length: n }, (_, i) => i + start);
  DP.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  DP.clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Fictional bot names — never use real contestant names.
  DP.BOT_NAMES = ['Ash', 'Bex', 'Cato', 'Dara', 'Eno', 'Fen', 'Gil', 'Hana', 'Ivo', 'Juno', 'Kai', 'Lux', 'Mira', 'Nox', 'Oren', 'Pia', 'Quin', 'Rhea', 'Sol', 'Tae'];
  DP.botNames = (n) => DP.shuffle(DP.BOT_NAMES).slice(0, n);
  DP.COLORS = ['#e0303f', '#5aa9ff', '#3fbf7f', '#e8b64a', '#b47cff', '#ff8fb1', '#38d3d3', '#ff9a3c', '#9aa3b5', '#7fd36a', '#d36ab8', '#6a8cd3', '#c9a27a', '#5fd3a1', '#d3c35f', '#a35fd3'];

  // ---------- Modal ----------
  /**
   * DP.modal({ title, html | body(Node), buttons: [{label, value, primary}], dismissable })
   * Resolves with the clicked button's value (or null if dismissed).
   */
  DP.modal = function modal(opts) {
    return new Promise((resolve) => {
      const close = (v) => { backdrop.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape' && opts.dismissable !== false) close(null); };
      const body = DP.h('div', { class: 'dp-rules' });
      if (opts.html) body.innerHTML = opts.html;
      if (opts.body) body.appendChild(opts.body);
      const buttons = (opts.buttons || [{ label: 'OK', value: true, primary: true }]).map((b) =>
        DP.h('button', { class: 'dp-btn' + (b.primary ? ' primary' : ''), onclick: () => close(b.value) }, b.label));
      const dialog = DP.h('div', { class: 'dp-modal dp-pop', role: 'dialog', 'aria-modal': 'true' },
        opts.title ? DP.h('h2', null, opts.title) : null, body,
        DP.h('div', { class: 'dp-modal-actions' }, buttons));
      const backdrop = DP.h('div', { class: 'dp-modal-backdrop', onclick: (e) => { if (e.target === backdrop && opts.dismissable !== false) close(null); } }, dialog);
      document.body.appendChild(backdrop);
      document.addEventListener('keydown', onKey);
      const primary = dialog.querySelector('.dp-btn.primary');
      if (primary) primary.focus();
    });
  };
  DP.alert = (title, html) => DP.modal({ title, html });
  DP.confirm = (title, html) => DP.modal({ title, html, buttons: [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }] });
  /** DP.choose('Pick one', ['A','B']) -> resolves with the chosen item */
  DP.choose = (title, items, html) => DP.modal({ title, html, dismissable: false, buttons: items.map((it, i) => ({ label: String(it), value: it, primary: i === 0 })) });

  // ---------- Toast ----------
  let toastWrap;
  DP.toast = function toast(msg, ms = 2200) {
    if (!toastWrap) { toastWrap = DP.h('div', { class: 'dp-toast-wrap' }); document.body.appendChild(toastWrap); }
    const t = DP.h('div', { class: 'dp-toast' }, msg);
    toastWrap.appendChild(t);
    setTimeout(() => t.remove(), ms);
  };

  // ---------- Log ----------
  DP.log = function makeLog(parent) {
    const el = DP.h('div', { class: 'dp-log', 'aria-live': 'polite' });
    if (parent) parent.appendChild(el);
    return {
      el,
      add(msg) { el.appendChild(DP.h('div', null, msg)); el.scrollTop = el.scrollHeight; },
      clear() { DP.clear(el); },
    };
  };

  // ---------- Persistence (per-game best results) ----------
  const KEY = 'dp-games:v1';
  const readAll = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  DP.stats = {
    get(id) { return readAll()[id] || { played: 0, wins: 0 }; },
    record(id, win, extra) {
      try {
        const all = readAll();
        const s = all[id] || { played: 0, wins: 0 };
        s.played++; if (win) s.wins++;
        if (extra) Object.assign(s, extra);
        all[id] = s; localStorage.setItem(KEY, JSON.stringify(all));
      } catch (e) { /* storage unavailable */ }
    },
  };

  // ---------- Registry lookup ----------
  DP.findGame = (id) => (window.DP_GAMES || []).find((g) => g.id === id);
  DP.SEASONS = { 1: 'Season 1', 2: 'Season 2 · Death Room', 3: 'Season 3 · Dead Again' };

  // ---------- Page mount ----------
  let current = null;
  /**
   * DP.mount({ id, rules, title?, subtitle?, showRulesFirst? }) -> { main, header, setStatus }
   * - id must match an entry in games/registry.js (title/season/category taken from it).
   * - rules: HTML string shown in the Rules modal (and on first visit).
   */
  DP.mount = function mount(opts) {
    const meta = DP.findGame(opts.id) || {};
    const title = opts.title || meta.title || 'Game';
    document.title = title + ' · Plan Games';
    const sub = opts.subtitle || [DP.SEASONS[meta.season], meta.category, meta.day ? 'Day ' + meta.day : null].filter(Boolean).join(' · ');
    const home = opts.homeHref || '../../../index.html';

    const showRules = () => DP.modal({ title: 'How to play — ' + title, html: opts.rules || '<p>No rules provided.</p>', buttons: [{ label: 'Got it', value: true, primary: true }] });
    const header = DP.h('header', { class: 'dp-header' },
      DP.h('a', { class: 'dp-iconbtn', href: home, 'aria-label': 'Back to game list' }, '←'),
      DP.h('div', { class: 'dp-title' }, DP.h('strong', null, title), DP.h('small', null, sub)),
      DP.h('button', { class: 'dp-iconbtn', onclick: showRules, 'aria-label': 'Rules' }, 'Rules'));
    const main = DP.h('main', { class: 'dp-main' });
    document.body.appendChild(header);
    document.body.appendChild(main);

    const seenKey = 'dp-rules-seen:' + (opts.id || title);
    let seen = false; try { seen = localStorage.getItem(seenKey) === '1'; } catch (e) {}
    if (opts.showRulesFirst !== false && !seen) {
      setTimeout(() => { showRules(); try { localStorage.setItem(seenKey, '1'); } catch (e) {} }, 50);
    }
    current = { id: opts.id, main, header, showRules };
    return current;
  };

  /**
   * DP.showResult({ win, title, text|html, onAgain }) — end-of-game dialog with Play again / Game list.
   * Records stats automatically when win is a boolean.
   */
  DP.showResult = async function showResult(o) {
    if (current && typeof o.win === 'boolean') DP.stats.record(current.id, o.win);
    const v = await DP.modal({
      title: o.title || (o.win ? 'Victory' : 'Defeat'),
      html: o.html || (o.text ? '<p>' + DP.esc(o.text) + '</p>' : ''),
      dismissable: false,
      buttons: [{ label: 'Game list', value: 'home' }, { label: 'Play again', value: 'again', primary: true }],
    });
    if (v === 'again') { if (o.onAgain) o.onAgain(); else location.reload(); }
    else location.href = '../../../index.html';
  };

  /** Countdown timer. DP.timer(seconds, onTick(remaining), onDone) -> { stop(), el } */
  DP.timer = function timer(seconds, onTick, onDone) {
    let left = seconds; const el = DP.h('span', { class: 'dp-pill' }, '⏱ ' + left + 's');
    const id = setInterval(() => {
      left--; el.textContent = '⏱ ' + Math.max(0, left) + 's';
      if (onTick) onTick(left);
      if (left <= 0) { clearInterval(id); if (onDone) onDone(); }
    }, 1000);
    return { el, stop: () => clearInterval(id), get left() { return left; } };
  };

  window.DP = DP;
})();
