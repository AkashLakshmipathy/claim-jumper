import { reddit, redis } from '@devvit/web/server';
import { dayOf } from './game';

const postKey = (postId: string): string => `post:${postId}`;
const dayPostKey = (day: number): string => `day:${day}:post`;

/** Which day a post belongs to, or null for a post this app did not record. */
export const dayOfPost = async (postId: string | undefined): Promise<number | null> => {
  if (!postId) return null;
  const raw = await redis.get(postKey(postId));
  return raw === undefined ? null : Number(raw);
};

/**
 * Create the post for today's map. Does nothing if today already has one,
 * so the scheduler and the menu item cannot double-post.
 */
export const createDailyPost = async (): Promise<{ id: string; created: boolean }> => {
  const day = dayOf(Date.now());
  const existing = await redis.get(dayPostKey(day));
  if (existing) return { id: existing, created: false };

  const post = await reddit.submitCustomPost({
    title: `Claim Jumper · Day ${day} · Three claims. Split the gold. Solve the riddle.`,
  });
  await redis.set(postKey(post.id), String(day));
  await redis.set(dayPostKey(day), post.id);
  return { id: post.id, created: true };
};
