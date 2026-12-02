import { Hono } from 'hono';
import { dayOf } from '../core/game';
import { announceDay, createDailyPost } from '../core/post';

export const scheduler = new Hono();

/** Runs at 00:00 UTC every day (see `scheduler` in devvit.json). */
scheduler.post('/daily-post', async (c) => {
  try {
    const post = await createDailyPost();
    // Today's post first, so the results comment can link to it.
    await announceDay(dayOf(Date.now()) - 1, post.id).catch((error: unknown) =>
      console.error(`Announcing yesterday failed: ${error}`)
    );
    return c.json(
      { status: 'success', postId: post.id, created: post.created },
      200
    );
  } catch (error) {
    console.error(`Daily post failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
});
