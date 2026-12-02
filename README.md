# Claim Jumper

A daily gold-rush game for Reddit, built on Devvit Web.

Stake three claims on the day's map. Gold in a plot is split between everyone
who digs it, so the richest-looking plot is usually the worst pick. One plot
hides the Mother Lode, and only the Sheriff's riddle points to it. Results are
revealed the next day.

## Layout

- `src/shared`: game rules, used by both sides. Map generator (`map.ts`),
  riddle engine (`riddle.ts`), scoring and the computer-played "locals"
  (`scoring.ts`).
- `src/server`: Hono server. `core/game.ts` holds all game logic against a
  small storage interface. `core/post.ts` and `routes/` connect it to Reddit.
- `src/client`: React client. `splash.tsx` is the inline post view, `game.tsx`
  is the expanded game, `MapView.tsx` draws the survey map.
- `tools/local-server.ts`: local stand-in for the Devvit server.

## Commands

- `npm test`: unit tests.
- `npm run test:types`: type check.
- `npm run build`: production build.
- `npm run local:api` and `npm run local:web`: local preview without Reddit.
  Open `http://localhost:5180/game.html`. `POST /dev/advance` moves the clock
  forward one day.
- `npm run login`, then `npm run dev`: playtest on Reddit.
- `npm run deploy`: upload a new version. `npm run launch`: publish for review.

## Days

Day 1 starts at `LAUNCH_MS` in `src/server/core/game.ts`. Days roll over at
00:00 UTC. The scheduler in `devvit.json` creates each day's post.
