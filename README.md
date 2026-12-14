<img src="assets/icon.svg" width="64" height="64" alt="">

# devils-plan-games

HTML5 versions of all 55 games from seasons 1–3 of the strategy reality show: main matches, prize, prison and exile matches, finals, and hidden stages. They play on a phone or a desktop. Multiplayer games put you against AI bots, and the puzzles are solo.

Unofficial fan project for learning the rules. The rules are adapted from public episode summaries, and each game's **Rules** panel lists the house rules used to fill gaps.

## Run

No build step. Do one of the following:

- Open `index.html` directly in a browser, or
- `npx serve .` and visit the printed URL (this works for phones on the same network), or
- Push to GitHub Pages or any static host.

## Playing together (LAN or online)

Each game can be hosted from its "How do you want to play?" screen. Everything runs in the browser; nobody has to install or run a server.

1. **Host:** open the game and tap **Host game**. You get a 4-letter room code and a share link.
2. **Join:** friends open the same site on their phones, then tap **Join a friend's game with a code** on the home page, or open the link.
3. **Start:** once everyone is in, the host taps **Start**. Bots fill any empty seats, and each device shows only that player's secrets.

The devices connect over WebRTC. The free public PeerJS broker is used only to exchange the room code at the start, so every device needs internet access to connect. After that, game traffic goes directly between devices over the LAN. For phones to open the site, it has to be hosted somewhere over http(s), for example GitHub Pages.

The host's device runs the game. If a player drops for more than 20 seconds, a bot plays for them until they reconnect, and reloading the page rejoins the room.

## Structure

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short: `shared/` holds the UI kit and runtime, `games/registry.js` lists every game, and each game lives in `games/s<season>/<slug>/` as `index.html`, `engine.js` (pure logic and bots, which Node can test) and `game.js` (the UI).
