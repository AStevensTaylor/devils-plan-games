// Headless multi-device test for LAN play.
// Usage: node tools/nettest.mjs <game-id> [--clients 1] [--steps 300] [--shots DIR] [--chrome PATH]
// Starts a throwaway static server, opens 1 host tab + N client tabs in headless Chromium,
// drives the DPNet lobby (host → room code → clients join → Start), then taps random controls in
// every tab and reports JS errors, stray null/undefined/NaN text and whether each tab rendered a game.
// Needs internet (PeerJS broker). Chromium: `nix build nixpkgs#chromium --no-link --print-out-paths`.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const gameId = args[0];
const VIA_HOME = args.includes('--via-home');
const NCLIENTS = +opt('clients', 1), STEPS = +opt('steps', 300), SHOTS = opt('shots', null);
let CHROME = opt('chrome', process.env.CHROME);
if (!CHROME) { try { CHROME = execSync('ls -d /nix/store/*-chromium-*/bin/chromium 2>/dev/null | head -1').toString().trim(); } catch {} }
if (!gameId || !CHROME) { console.error('usage: node tools/nettest.mjs <game-id> [--clients N] [--steps N] [--chrome PATH]'); process.exit(2); }
const w = {}; new Function('window', fs.readFileSync(ROOT + '/games/registry.js', 'utf8'))(w);
const game = w.DP_GAMES.find((g) => g.id === gameId);
if (!game) { console.error('unknown game id ' + gameId); process.exit(2); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(0, '127.0.0.1');
await new Promise((r) => srv.once('listening', r));
const BASE = 'http://127.0.0.1:' + srv.address().port + '/';

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'nettest-'));
const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + prof,
  '--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((res) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) res(m[0]); }); });
const ws = new WebSocket(wsUrl); await new Promise((r) => (ws.onopen = r));
let nid = 0; const pend = new Map(); const listeners = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } else listeners.forEach((f) => f(m)); };
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++nid; pend.set(id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const INIT = `(() => {
  try { localStorage.setItem('dp-rules-seen:${gameId}', '1'); } catch (e) {}
  let dp; Object.defineProperty(window, 'DP', { configurable: true, get() { return dp; }, set(v) { dp = v; const st = window.setTimeout.bind(window); v.sleep = (ms) => new Promise((r) => st(r, Math.min(ms || 0, 3000) * 0.08)); } });
})()`;

async function tab(label, url) {
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const t = { label, sessionId, targetId, errs: [] };
  listeners.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') t.errs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n').slice(0, 3).join(' | '));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') t.errs.push('CONSOLE ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
  });
  await send('Runtime.enable', {}, sessionId); await send('Page.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: INIT }, sessionId);
  await send('Page.navigate', { url }, sessionId);
  t.eval = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId); if (r.result?.exceptionDetails) t.errs.push('EVAL ' + r.result.exceptionDetails.text); return r.result?.result?.value; };
  return t;
}
const clickText = (t, re) => t.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => !x.disabled && ${re}.test(x.textContent)); if (b) { b.click(); return true; } return false; })()`);
async function until(fn, ms = 20000, what = 'condition') { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout waiting for ' + what); await sleep(250); } }

const result = { game: gameId, ok: false, tabs: [] };
let tabs = [];
try {
  const host = await tab('host', BASE + game.path);
  tabs.push(host);
  await sleep(1200);
  // Some games may show their own menu before/after DPNet.setup; click through to the "Host" choice.
  await until(() => clickText(host, /^Host game/), 15000, 'host button (is DPNet.setup called on load?)');
  const code = await until(() => host.eval(`(() => { const m = document.querySelector('.dp-modal h2'); const r = m && /^Room ([A-Z]{4})$/.exec(m.textContent); return r && r[1]; })()`), 20000, 'room code');
  console.log('room', code);
  for (let i = 0; i < NCLIENTS; i++) {
    const c = await tab('client' + (i + 1), VIA_HOME ? BASE + 'index.html' : BASE + game.path + '?join=' + code);
    tabs.push(c);
    if (VIA_HOME) {
      await sleep(800);
      await c.eval("document.getElementById('joinBtn').click()");
      await until(() => c.eval(`(() => { const i = [...document.querySelectorAll('.dp-modal input')].find(x => x.placeholder === 'ABCD'); if (!i) return false; i.value = '${code}'; return true; })()`), 15000, 'home join sheet');
      await clickText(c, /^Join$/);
      await until(() => c.eval(`location.pathname.includes('${game.path}'.replace('index.html',''))`), 20000, 'redirect to game page');
      await sleep(1000);
    }
  }
  for (const c of tabs.slice(1)) {
    await until(() => c.eval(`(() => { const i = [...document.querySelectorAll('.dp-modal input')].find(x => x.placeholder === 'Your name'); if (!i) return false; i.value = '${c.label}'; return true; })()`), 15000, c.label + ' join sheet');
    await clickText(c, /^Join$/);
  }
  await until(() => host.eval(`(() => { const b = [...document.querySelectorAll('button')].find(x => /^Start with ${NCLIENTS + 1} player/.test(x.textContent)); return !!b; })()`), 30000, 'all clients in lobby');
  await clickText(host, /^Start with/);
  await until(async () => { for (const c of tabs.slice(1)) if (await c.eval(`!!document.querySelector('.dp-modal h2') && /Join a game/.test(document.querySelector('.dp-modal h2').textContent)`)) return false; return true; }, 20000, 'clients leave lobby');
  console.log('started');
  await sleep(1500);

  // Monkey phase: tap random enabled controls in every tab, round-robin.
  const MONKEY = `(() => {
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const modal = [...document.querySelectorAll('.dp-modal-backdrop')].pop();
    let c = [...(modal || document).querySelectorAll('button,[role=button],.dp-cell,[onclick],svg [data-i],svg circle,svg polygon,svg rect')].filter(e => !e.disabled && vis(e) && e.tagName !== 'A' && !/game list|leave|resign|^back$/i.test(e.textContent.trim()));
    if (c.length) { const e = c[Math.floor(Math.random() * c.length)]; const r = e.getBoundingClientRect();
      for (const tp of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) e.dispatchEvent(new (tp.startsWith('pointer') ? PointerEvent : MouseEvent)(tp, { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 1 })); }
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = tw.nextNode())) { if (/(^|[^a-z])(null|undefined|NaN)([^a-z]|$)|object HTML\\w*Element/.test(n.nodeValue) && !n.parentElement.closest('.dp-rules')) return 'TEXT ' + n.nodeValue.trim().slice(0, 60); }
    return null; })()`;
  for (let i = 0; i < STEPS; i++) {
    for (const t of tabs) { const v = await t.eval(MONKEY); if (v && !t.errs.includes(v)) t.errs.push(v); }
    await sleep(40);
  }
  for (const t of tabs) {
    const info = await t.eval(`({ sw: document.documentElement.scrollWidth, iw: innerWidth, text: (document.querySelector('.dp-main')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 160), modal: document.querySelector('.dp-modal h2')?.textContent || '' })`);
    if (info.sw > info.iw + 1) t.errs.push('OVERFLOW ' + info.sw + '>' + info.iw);
    if (!info.text) t.errs.push('EMPTY main area');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); const s = await send('Page.captureScreenshot', { format: 'png' }, t.sessionId); fs.writeFileSync(path.join(SHOTS, gameId + '-' + t.label + '.png'), Buffer.from(s.result.data, 'base64')); }
    result.tabs.push({ tab: t.label, errs: t.errs, text: info.text, modal: info.modal });
  }
  result.ok = result.tabs.every((t) => !t.errs.length);
} catch (e) {
  result.error = e.message;
  for (const t of tabs) result.tabs.push({ tab: t.label, errs: t.errs, text: await t.eval(`(document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 200)`).catch(() => '') });
}
console.log(JSON.stringify(result, null, 1));
ws.close(); proc.kill(); srv.close(); try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(result.ok ? 0 : 1);
