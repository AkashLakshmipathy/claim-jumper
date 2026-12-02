import { context, reddit, redis } from '@devvit/web/server';
import { buildApi } from '../core/apiRoutes';
import { GameError } from '../core/game';
import { dayOfPost } from '../core/post';

export const api = buildApi(async () => {
  const { userId, postId } = context;
  const name = userId ? await reddit.getCurrentUsername() : undefined;
  return {
    store: redis,
    user: userId && name ? { id: userId, name } : null,
    postDay: await dayOfPost(postId),
    now: Date.now(),
    comment: async (text) => {
      if (!postId) throw new GameError('Open the game from a post to share.');
      // Posted from the player's own account, only when they press Share.
      await reddit.submitComment({ id: postId, text, runAs: 'USER' });
    },
  };
});
