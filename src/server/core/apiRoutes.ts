import { Hono } from 'hono';
import type {
  ClaimResponse,
  DeskResponse,
  ErrorResponse,
  PostedResponse,
  Reveal,
  ShareResponse,
  SignResponse,
  StateResponse,
  SurveyResponse,
} from '../../shared/api';
import {
  fileClaim,
  GameError,
  getDesk,
  getReveal,
  getState,
  plantSign,
  practiceDig,
  dayOf,
  shareFiled,
  shareResult,
  submitDesign,
  surveyPlot,
  type User,
} from './game';
import type { Store } from './store';

export type RequestDeps = {
  store: Store;
  user: User | null;
  /** Day the current post belongs to, or null when unknown. */
  postDay: number | null;
  now: number;
  /** Posts a comment as the current user on the post for `day`. */
  comment: (text: string, day: number) => Promise<void>;
};

const readPicks = (body: unknown): number[] => {
  if (typeof body !== 'object' || body === null || !('picks' in body))
    return [];
  const { picks } = body;
  if (!Array.isArray(picks)) return [];
  return picks.filter((p): p is number => typeof p === 'number');
};

const readNumber = (body: unknown, field: string): number => {
  if (typeof body !== 'object' || body === null) return Number.NaN;
  const value: unknown = Object.entries(body).find(
    ([key]) => key === field
  )?.[1];
  return typeof value === 'number' ? value : Number.NaN;
};

/**
 * `?live=1` plays today's map from any post, so an old post is never a dead end.
 * Null means "today" to the game core.
 */
const dayFor = (
  live: string | undefined,
  postDay: number | null
): number | null => (live === '1' ? null : postDay);

/**
 * The game's HTTP API. It knows nothing about Devvit: the caller supplies
 * storage, the current user, and the clock for each request.
 */
export const buildApi = (deps: () => Promise<RequestDeps>): Hono => {
  const api = new Hono();

  api.onError((error, c) => {
    if (error instanceof GameError) {
      return c.json<ErrorResponse>(
        { type: 'error', message: error.message },
        400
      );
    }
    console.error('API error:', error);
    return c.json<ErrorResponse>(
      { type: 'error', message: 'Something broke at the claims office.' },
      500
    );
  });

  api.get('/state', async (c) => {
    const { store, user, postDay, now } = await deps();
    return c.json<StateResponse>(
      await getState(store, user, dayFor(c.req.query('live'), postDay), now)
    );
  });

  api.post('/claim', async (c) => {
    const { store, user, postDay, now } = await deps();
    const picks = readPicks(await c.req.json());
    return c.json<ClaimResponse>(
      await fileClaim(
        store,
        user,
        dayFor(c.req.query('live'), postDay),
        picks,
        now
      )
    );
  });

  api.post('/practice', async (c) => {
    const { store, user, now } = await deps();
    const picks = readPicks(await c.req.json());
    return c.json<Reveal>(await practiceDig(store, user, picks, now));
  });

  api.get('/reveal', async (c) => {
    const { store, user, now } = await deps();
    const day = Number(c.req.query('day'));
    if (!Number.isInteger(day)) throw new GameError('Which day?');
    return c.json<Reveal>(await getReveal(store, user, day, now));
  });

  api.post('/survey', async (c) => {
    const { store, user, postDay, now } = await deps();
    const cell = readNumber(await c.req.json(), 'cell');
    return c.json<SurveyResponse>(
      await surveyPlot(
        store,
        user,
        dayFor(c.req.query('live'), postDay),
        cell,
        now
      )
    );
  });

  api.post('/sign', async (c) => {
    const { store, user, postDay, now } = await deps();
    const body: unknown = await c.req.json();
    return c.json<SignResponse>(
      await plantSign(
        store,
        user,
        dayFor(c.req.query('live'), postDay),
        readNumber(body, 'cell'),
        readNumber(body, 'phrase'),
        now
      )
    );
  });

  api.post('/share', async (c) => {
    const { store, user, now, comment } = await deps();
    const body: unknown = await c.req.json();
    const kind =
      typeof body === 'object' && body !== null && 'kind' in body
        ? body.kind
        : 'result';
    if (kind === 'filed') {
      await shareFiled(store, user, now, comment);
      return c.json<ShareResponse>({ type: 'share', day: dayOf(now) });
    }
    const day = readNumber(body, 'day');
    if (!Number.isInteger(day)) throw new GameError('Which day?');
    await shareResult(store, user, day, now, comment);
    return c.json<ShareResponse>({ type: 'share', day });
  });

  api.get('/sheriff', async (c) => {
    const { store, user, now } = await deps();
    return c.json<DeskResponse>(await getDesk(store, user, now));
  });

  api.post('/sheriff', async (c) => {
    const { store, user, now } = await deps();
    const body: unknown = await c.req.json();
    const design =
      typeof body === 'object' && body !== null && 'design' in body
        ? body.design
        : null;
    return c.json<PostedResponse>(await submitDesign(store, user, design, now));
  });

  return api;
};
