import { context, reddit, redis } from '@devvit/web/server';
import { buildApi } from '../core/apiRoutes';
import { GameError } from '../core/game';
import { dayOfPost, postOfDay } from '../core/post';

export const api = buildApi(async () => {
  const { userId, postId } = context;
  const name = userId ? await reddit.getCurrentUsername() : undefined;
  return {
    store: redis,
    user: userId && name ? { id: userId, name } : null,
    postDay: await dayOfPost(postId),
    now: Date.now(),
    comment: async (text, day) => {
      // A result belongs in its own day's thread, wherever the player opened it.
      const target = (await postOfDay(day)) ?? postId;
      if (!target) throw new GameError('That day has no post to comment on.');
      // Posted from the player's own account, only when they press Share.
      await reddit.submitComment({ id: target, text, runAs: 'USER' });
    },
  };
});
