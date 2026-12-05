import { context, reddit, redis } from '@devvit/web/server';
import { closeDay, dayOf, getMap } from './game';
import { riddleTease } from '../../shared/riddle';
import { DEFAULT_SHERIFF } from '../../shared/map';

const postKey = (postId: string): string => `post:${postId}`;
const dayPostKey = (day: number): string => `day:${day}:post`;

/** Which day a post belongs to, or null for a post this app did not record. */
export const dayOfPost = async (
  postId: string | undefined
): Promise<number | null> => {
  if (!postId) return null;
  const raw = await redis.get(postKey(postId));
  return raw === undefined ? null : Number(raw);
};

const isPostId = (id: string | undefined): id is `t3_${string}` =>
  id?.startsWith('t3_') ?? false;

/** The post this app made for a day, if any. */
export const postOfDay = async (
  day: number
): Promise<`t3_${string}` | null> => {
  const id = await redis.get(dayPostKey(day));
  return isPostId(id) ? id : null;
};

/**
 * Keep today's map pinned at the top of the subreddit, under any post a
 * moderator pinned first ("Start here"), and unpin yesterday's. A failure
 * here never stops the day's post.
 */
const pinToday = async (day: number, todayId: string): Promise<void> => {
  try {
    const yesterdayId = await postOfDay(day - 1);
    if (yesterdayId && yesterdayId !== todayId) {
      const yesterday = await reddit.getPostById(yesterdayId);
      if (yesterday.stickied) await yesterday.unsticky();
    }
    if (isPostId(todayId)) {
      const today = await reddit.getPostById(todayId);
      if (!today.stickied) await today.sticky();
    }
  } catch (error) {
    console.error(`Pinning the map for day ${day} failed: ${String(error)}`);
  }
};

/**
 * Create the post for today's map and pin it. Does nothing more than pin if
 * today already has one, so the scheduler and the menu item cannot
 * double-post.
 */
export const createDailyPost = async (): Promise<{
  id: string;
  created: boolean;
}> => {
  const day = dayOf(Date.now());
  const existing = await redis.get(dayPostKey(day));
  if (existing) {
    await pinToday(day, existing);
    return { id: existing, created: false };
  }

  // Each day's title quotes its own riddle, so the feed shows something new every day.
  const map = await getMap(redis, day);
  const tease = riddleTease(map.riddle);
  // A player's map carries their name to the feed: the Sheriff's credit.
  const by =
    map.sheriff === DEFAULT_SHERIFF ? '' : ` · drawn by u/${map.sheriff}`;
  const post = await reddit.submitCustomPost({
    title: `Claim Jumper · Day ${day} · "${tease}"${by}`,
  });
  await redis.set(postKey(post.id), String(day));
  await redis.set(dayPostKey(day), post.id);
  await pinToday(day, post.id);
  return { id: post.id, created: true };
};

/** Reddit accepts at most this many flairs per batch call. */
const FLAIR_BATCH = 100;

/**
 * Wrap up a closed day on Reddit: give every player flair for their title and
 * lifetime gold, and pin a results comment on that day's post. Safe to run
 * twice: the comment is only posted the first time. Each step fails alone,
 * so a subreddit without user flair still gets its results comment.
 */
export const announceDay = async (
  day: number,
  todayPostId: string
): Promise<void> => {
  const { first, flairs, summary } = await closeDay(redis, day);
  const subredditName = context.subredditName;

  if (subredditName) {
    for (let i = 0; i < flairs.length; i += FLAIR_BATCH) {
      try {
        await reddit.setUserFlairBatch(
          subredditName,
          flairs.slice(i, i + FLAIR_BATCH)
        );
      } catch (error) {
        console.error(`Flair for day ${day} failed: ${error}`);
      }
    }
  }

  const postId = await redis.get(dayPostKey(day));
  if (!first || !isPostId(postId)) return;
  try {
    const link = isPostId(todayPostId)
      ? `https://www.reddit.com/comments/${todayPostId.slice(3)}`
      : null;
    const text = link
      ? `${summary}\n\n[Today's map is up: Day ${day + 1}](${link})`
      : summary;
    const comment = await reddit.submitComment({
      id: postId,
      text,
      runAs: 'APP',
    });
    await comment.distinguish(true);
  } catch (error) {
    console.error(`Results comment for day ${day} failed: ${error}`);
  }
};
