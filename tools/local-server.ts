/**
 * Local stand-in for the Devvit server, for previewing the client outside
 * Reddit. Same API routes and game logic, in-memory storage, one fake user.
 *
 *   npx tsx tools/local-server.ts
 *
 * POST /dev/advance moves the clock forward one day.
 * POST /dev/reset   clears all data.
 */
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { buildApi } from '../src/server/core/apiRoutes';
import {
  dayOf,
  fileClaim,
  getReveal,
  plantSign,
} from '../src/server/core/game';
import { PHRASES } from '../src/shared/signs';
import { memoryStore, type Store } from '../src/server/core/store';
import { hashSeed, mulberry32, shuffle } from '../src/shared/rng';
import { PLOTS } from '../src/shared/types';

const DAY_MS = 86_400_000;
const NAMES = [
  'dusty_pan',
  'rusty_spur',
  'gulch_gus',
  'sagebrush_sue',
  'silt_sifter',
  'panhandle_pete',
  'assay_annie',
  'creekwalker',
];

let store: Store = memoryStore();
let offset = 0;
const now = (): number => Date.now() + offset;

/** Fill a day with a handful of pretend players so results look alive. */
const seedDay = async (day: number): Promise<void> => {
  const at = Date.now() + offset - (dayOf(now()) - day) * DAY_MS;
  const rng = mulberry32(hashSeed(`seed-${day}`));
  const cells = Array.from({ length: PLOTS }, (_, i) => i);
  for (const name of NAMES) {
    const picks = shuffle(rng, cells).slice(0, 3);
    const user = { id: `t2_${name}`, name };
    await fileClaim(store, user, day, picks, at).catch(() => undefined);
    // Half of them plant a sign, true or not.
    if (rng() < 0.5) {
      await plantSign(
        store,
        user,
        day,
        Math.floor(rng() * PLOTS),
        Math.floor(rng() * PHRASES.length),
        at
      ).catch(() => undefined);
    }
  }
};

const app = new Hono();
app.route(
  '/api',
  buildApi(async () => ({
    store,
    user: { id: 't2_local', name: 'local_prospector' },
    postDay: null,
    now: now(),
    comment: async (text) => {
      console.log(`[comment as local_prospector]\n${text}`);
    },
  }))
);

app.post('/dev/advance', async (c) => {
  await seedDay(dayOf(now()));
  offset += DAY_MS;
  return c.json({ today: dayOf(now()) });
});

app.post('/dev/reset', async (c) => {
  store = memoryStore();
  offset = 0;
  await seedDay(dayOf(now()) - 1);
  return c.json({ today: dayOf(now()) });
});

/** Make the local user yesterday's top earner, so the Sheriff's desk opens. */
app.post('/dev/crown', async (c) => {
  const day = dayOf(now()) - 1;
  const reveal = await getReveal(store, null, day, now());
  const key = `day:${day}:result`;
  const result: { counts: number[]; entries: { id: string }[] } = JSON.parse(
    (await store.get(key)) ?? '{}'
  );
  const me = {
    id: 't2_local',
    name: 'local_prospector',
    picks: [reveal.map.lode, 0, 1],
    haul: 999,
  };
  result.entries = [me, ...result.entries.filter((e) => e.id !== me.id)];
  await store.set(key, JSON.stringify(result));
  return c.json({ sheriffOfDay: day + 2 });
});

await seedDay(dayOf(now()) - 1);
await seedDay(dayOf(now()));
serve({ fetch: app.fetch, port: 8787 });
console.log('Claim Jumper local API on http://localhost:8787');
