# Claim Jumper

A daily gold-rush game for Reddit, built on Devvit Web.

Every day a new survey map of a frontier town appears in the subreddit.
Somewhere under it lies the **Mother Lode**, and the only way to find it is
the Sheriff's riddle. Everyone stakes three claims. At midnight UTC the dig
closes and the gold in every plot is **split between everyone who dug it**,
so the richest-looking plot is often the worst place to be. The day's
richest prospector becomes the **Sheriff** and draws a later day's map for
the whole community: their own riddle, their own fool's gold, their own
forged papers.

One play takes two or three minutes. Come back the next day for the split,
your rank, and a new map.

## How to play

### 1. Read the riddle

The riddle starts at a landmark and walks across the map:

> _Begin at where the town comes to wish,_
> _the one farthest from where the quiet folk sleep._
> _Push toward the cold star until you stand on the twin ribbons._
> _Swing to your right and go one claim's width._
> _There the Mother Lode sleeps._

- Landmarks are never named plainly. "Where the town comes to wish" is the
  well; "where the quiet folk sleep" is the graveyard. Tap **Key** to see
  every landmark on today's map.
- Directions come from the sky ("the cold star" is north, "sunrise" is east)
  or from where you face ("bear left", "double back").
- Legs end after a number of strides, at the river ("the silver road"), at
  the railway ("the twin ribbons"), at a landmark ("until you reach where
  the bell keeps the hours"), or at the edge of the map.
- Each day asks something different of its riddle: the river one day, a
  landmark the next, then the railway, then the edge.
- One day in three, the riddle ends **on the papers**: "Of the plots beside you,
  dig where the clean-sealed paper promises most." The walk brings you to a
  spot, and only the assays tell you which neighbouring plot (north, south,
  east or west; never diagonal) holds the lode.
- Tap a line of the riddle to strike it off once you have walked it.
- Stuck on the frontier talk? Tap **Plain words** above the riddle for a
  short note after each direction, count and feature ("north", "the river",
  "3 strides"). The practice dig starts with them on; real days start with
  them off. Landmarks are never translated.

### 2. Stake three claims

Tap three plots on the map. One should be where the riddle ends; the other
two are your read of the land:

- **Ground**: glitter shows gold near the surface. Pale, brassy glitter is
  fool's gold and holds nothing.
- **Assays** (from your first real day): each plot's assay paper gives a
  range. A ringed seal with a tick is honest; a red blot is a forgery.
- **Crowd**: twenty townsfolk ("locals") dig every day, and they chase
  glitter. Tap **Crowd** to see their tents: none where one or no townsfolk dig,
  up to three on a rush. A rich plot that everyone digs pays little each; a
  plot with few tents can pay more. Tents show the townsfolk only: riddle
  solvers dig by night and pitch none, so the tents never give the Mother
  Lode away, and other players' claims are shown only after you file. The
  game tells you how many players have filed so far.

Tap **File claims** when your three stakes are down. To move a stake, tap it
again or press × in the ledger.

### 3. See what you struck

The moment you file, the gold under your three plots is dug up and shown on
the map. Each plot in the ledger reads as a sum: its gold, divided by
everyone on it so far, is your share, with the finder's cap of 30 on the
Mother Lode. Below it is where you would place if the dig closed now, and
who you are ranked against (players and the five named townsfolk). The split itself waits for midnight UTC,
because more diggers may still come.

### 4. Come back for the split

The next day's post opens on your result: each of your plots, its gold
divided by its diggers, your share, your haul and your rank. The riddle's
path is drawn across the map and the Mother Lode is marked with a star.

- **The Mother Lode** holds 150 to 250 gold, but each finder takes **at most
  30** from it. The riddle gets you into the race; your other two picks win
  it.
- **The race**: you are ranked against the other players and five named
  townsfolk who dig every day: Ol' Whiskers always solves the riddle, Silent
  Sal sometimes does, Calamity Jo trusts any clean paper, Nugget Ned chases
  glitter and Two-Mule Tom digs wherever his mules stop. Beating Whiskers
  takes the riddle and two good reads.
- **Streaks** count days in a row with filed claims.
- **Titles** grow with lifetime gold: Tenderfoot, Prospector, Sourdough,
  Forty-Niner, Bonanza King. Your title shows as your subreddit flair.

### 5. Become the Sheriff

The richest prospector of a day becomes the Sheriff and draws the map for
two days later in the **Sheriff's desk**:

1. **Land**: place three to six landmarks. Two of a kind make a harder
   riddle.
2. **Riddle**: choose where it starts and its legs. The game checks that the
   riddle has exactly one answer and writes it in verse.
3. **Gold**: hide two fool's gold plots, a buried vein, and two forged
   assays.

On their day the Sheriff cannot dig. They earn a bounty for every claim
their traps catch, plus a bonus if no player solves their riddle, and their
streak carries on. If the Sheriff does not draw a map, the game draws one.

### Unlocks

The first visit is kept simple, and new tools arrive one per day, each with
a one-line "NEW" hint:

| When           | What appears                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First visit    | A **practice dig** on yesterday's map, scored at once. Ground only, unless its riddle ends on the papers                                                                  |
| First real day | **Assay papers**                                                                                                                                                          |
| Second day     | **Signs**: after filing, plant one sign on any plot ("Struck gold here", "Sheriff's trap"…). It carries your name and your record of honest signs. Tap a board to read it |
| Third day      | **The surveyor**: trade one claim to learn a plot's gold. Their rope reaches 40 gold; richer plots read "40 or more"                                                      |

## Reddit features

- **A new post every day** at 00:00 UTC, titled with a line of that day's
  riddle. Old posts show how your dig went that day, then lead into today's
  map.
- **Feed card**: the inline post shows today's map, a riddle teaser, and
  either your filed claims, your streak, or how many found yesterday's lode.
- **Pinned results comment** on each closed day's post: where the lode lay,
  who found it, the top three, the next Sheriff, and a link to today's map.
- **Flair**: every player gets their title and lifetime gold, or a Sheriff
  star.
- **Share to comments**: after filing, post a spoiler-free line ("⛏ ⭐ 🟨 ⬛
  Struck the Mother Lode"); after the split, post an emoji grid of your day.
  Every comment is shown as a preview first and posted only when you press
  **Post comment**.
- **Player-made content**: Sheriff maps and signs come from the community.

## For developers

### Layout

- `src/shared`: game rules, used by both sides. Map generator (`map.ts`),
  riddle engine (`riddle.ts`), scoring and the computer-played locals
  (`scoring.ts`), share texts (`share.ts`), titles (`titles.ts`).
- `src/server`: Hono server. `core/game.ts` holds all game logic against a
  small storage interface. `core/post.ts` and `routes/` connect it to Reddit:
  daily post, flair, results comment, comments posted as the player.
- `src/client`: React client. `splash.tsx` is the inline feed card,
  `game.tsx` is the expanded game, `MapView.tsx` draws the survey map,
  `SheriffEditor.tsx` is the Sheriff's desk, `Guide.tsx` holds the help and
  the map key.
- `tools/local-server.ts`: local stand-in for the Devvit server.

### Commands

- `npm test`: unit tests.
- `npm run test:types`: type check.
- `npm run lint`: lint.
- `npm run build`: production build.
- `npm run local:api` and `npm run local:web`: play locally without Reddit at
  `http://localhost:5180/game.html` (feed card: `splash.html`). Dev routes:
  `POST /dev/advance` moves the clock forward one day, `POST /dev/crown`
  makes you yesterday's winner, `POST /dev/reset` clears all data.
- `npm run login`, then `npm run dev`: playtest on Reddit.
- `npm run deploy`: upload a new version.
- `npm run launch`: publish for review. **Do not run this during the
  hackathon**: entries must stay unpublished.

### Days

Day 1 starts at `LAUNCH_MS` in `src/server/core/game.ts`. Days roll over at
00:00 UTC. The scheduler in `devvit.json` creates each day's post; a
subreddit menu item, "Claim Jumper: post today's map", creates it by hand.
