import { Hono } from 'hono';
import { createDailyPost } from '../core/post';

export const scheduler = new Hono();

/** Runs at 00:00 UTC every day (see `scheduler` in devvit.json). */
scheduler.post('/daily-post', async (c) => {
  try {
    const post = await createDailyPost();
    return c.json({ status: 'success', postId: post.id, created: post.created }, 200);
  } catch (error) {
    console.error(`Daily post failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
});
