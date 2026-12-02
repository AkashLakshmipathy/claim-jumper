import { describe, expect, it } from 'vitest';
import type { StateResponse } from '../../shared/api';
import { buildApi } from './apiRoutes';
import { LAUNCH_MS } from './game';
import { memoryStore } from './store';

const DAY = 86_400_000;
const now = LAUNCH_MS + 4 * DAY + 12 * 3_600_000; // Day 5, noon UTC
const store = memoryStore();
// An old post from Day 2.
const api = buildApi(async () => ({
  store,
  user: { id: 't2_ann', name: 'ann' },
  postDay: 2,
  now,
  comment: async () => undefined,
}));

describe('live flag', () => {
  it('keeps an old post on its own day by default', async () => {
    const res = await api.request('/state');
    const state: StateResponse = await res.json();
    expect(state.postDay).toBe(2);
    expect(state.open).toBe(false);
  });

  it('plays today from an old post with ?live=1', async () => {
    const state: StateResponse = await (
      await api.request('/state?live=1')
    ).json();
    expect(state.postDay).toBe(5);
    expect(state.open).toBe(true);
    const claim = await api.request('/claim?live=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ picks: [1, 2, 3] }),
    });
    expect(claim.status).toBe(200);
  });
});
