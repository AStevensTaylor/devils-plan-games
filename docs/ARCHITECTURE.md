# Architecture

Static site. No framework, no build step, no dependencies. It runs from `file://`, any static host (GitHub Pages, Netlify), or `npx serve .`.

```
index.html              Home page: season tabs → day sections → game cards (reads games/registry.js)
shared/style.css        Theme tokens + UI kit classes (dp-*) — mobile-first, dark/light
shared/dp.js            window.DP runtime: DOM helper, modal/toast, mount(), showResult(), stats, RNG, timer
games/registry.js       window.DP_GAMES — one entry per game {id, season, category, day, title, path, mode, blurb}
games/s<N>/<slug>/
  index.html            Boilerplate shell (see below)
  game.js               All game logic (classic script, wrapped in an IIFE)
  game.css              Optional game-specific styles
```

## Why vanilla JS

- There are 55 independent games. With no shared toolchain, any game can be built, debugged, or replaced in isolation.
- Classic scripts instead of ES modules, so double-clicking `index.html` works offline (modules are blocked on `file://`).
- The DOM with CSS grid handles almost every board and card layout and is touch-friendly by default. A game reaches for `<canvas>` only when it really needs it (for example, freehand line drawing).

## Game page contract

`games/s1/example/index.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Example</title>
<link rel="icon" href="../../../assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../../../shared/style.css">
<link rel="stylesheet" href="game.css">  <!-- optional -->
</head>
<body>
<script src="../../../shared/dp.js"></script>
<script src="../../../games/registry.js"></script>
<script src="game.js"></script>
</body>
</html>
```

`game.js`:

```js
(function () {
  const { h } = DP;
  const app = DP.mount({ id: 's1-example', rules: `<p>Goal…</p><h3>Turn</h3><ul><li>…</li></ul>` });
  function start() {
    DP.clear(app.main);
    // build UI into app.main …
    // on finish:
    // DP.showResult({ win: true, text: 'You scored 12', onAgain: start });
  }
  start();
})();
```

## Rules for every game

1. Single device. Multiplayer show games pit the human ("You") against AI bots that use DP.botNames(). Bots must play reasonably, not randomly. Optionally add local pass-and-play for 1v1 games.
2. Don't use real contestant names, show logos, or show artwork. Draw everything with CSS, SVG, emoji, or canvas, with no external assets or CDNs.
3. Work at 360px width with no horizontal scroll. Tap targets should be at least 40px. Keyboard and mouse should also work on desktop.
4. The Rules modal (the `rules` passed to DP.mount) explains the full rules, including any house rules invented to fill gaps in the source.
5. A game ends with DP.showResult. Bot turns should be animated or paced (DP.sleep) so the player can follow them, and the game log (DP.log) should narrate what happened.
6. Only touch your own `games/s<N>/<slug>/` directory. Do not edit shared files or the registry.

## Network play (LAN or online), browser only

`shared/net.js` (`window.DPNet`) connects devices with WebRTC data channels through PeerJS. The free public PeerJS broker only swaps the handshake for a 4-letter room code; after that, game traffic goes device to device. The library loads only when someone picks Host or Join. Joining by link (`?join=CODE`) or from the home page's "Join with code" button lands on the right game automatically. The site has to be served over http(s) (for example GitHub Pages) so other phones can open it.

**The model is host-authoritative.** The host's browser runs `engine.js`, the game loop and the bots exactly as in local play. Remote players take over bot seats. The host sends each seat a *view* that contains only what that seat may see, and *asks* that seat when it has to decide. A client never runs the engine's authoritative logic. It renders the views and answers the asks with the same UI the local human uses. If a client disconnects for more than 20 seconds while being asked, the ask's `fallback` (the bot move) is used, so a game never stalls.

The reference implementation is `games/s2/big-small/game.js` (search for `net`). The pattern:

1. In `index.html`, load `../../../shared/net.js` after `registry.js` and before `engine.js`.
2. At boot, replace the bare `start()` with:
   ```js
   (async () => {
     const r = await DPNet.setup({ id: '<game id>', min: 2, max: <seats> });
     if (!r) return start();                  // unchanged local game (menus, bots, pass-and-play)
     room = r;
     if (room.role === 'host') newGame('net'); else netClient();
   })();
   ```
   `DPNet.setup` always shows the "How do you want to play?" dialog first. If the player chooses "Play on this device", the game proceeds exactly as before.
3. **Host seats.** `room.players` is `[{id:'host', name, isHost:true}, ...clients]`, fixed at Start. Seat 0 is the host, the next seats are clients in join order, and any remaining seats are bots (when the game supports bots). `me` is the seat shown on this screen.
4. **`viewFor(seat)`** returns a JSON-safe, *redacted* snapshot: drop RNGs, decks and other players' secrets, and include names and `me: seat`. Never send state that seat isn't allowed to see. Players can open devtools.
5. **One decision path:** `decide(seat, kind, botFn)`. If the seat is remote, call `room.ask(id, kind, viewFor(seat), { fallback: botFn })`. If it's a local human, use the game's own wait. Otherwise run the bot.
6. **After every host render,** call `room.push(id, 'view', viewFor(i))` for each remote seat. Mirror log lines with `room.push('*', 'log', text)`.
7. **Client:** `room.on('view', v => { apply(v); render(); })`, then `room.onAsk(kind, v => { apply(v); return waitForLocalInput(kind); })`. Add `room.on('log')`, `room.on('cancel')`, and a `'result'` push that calls `DP.showResult` with `win` computed for `me`. "Play again" on the host starts a new game in the same room; on a client it waits for the host.
8. **Real-time games** (simultaneous input, races, buzzers) use `room.send(kind, data)` from the client and `room.on(kind, (fromId, data) => …)` on the host. The host stays the referee.
9. **Solo puzzles become races.** The host generates the puzzle and pushes the same puzzle to everyone. Clients report progress and finish via `room.send`, the host ranks everyone and pushes standings, and bot rivals fill the empty seats.
10. **Co-op games:** remote humans replace bot teammates.

Test with `node tools/nettest.mjs <game-id> --clients N --shots DIR`. This runs headless Chromium with one host tab and N client tabs, uses real WebRTC (internet is needed for the broker), taps random controls in every tab, and fails on JS errors, `null`/`undefined`/`NaN` text, overflow or an empty screen.
