import { context, reddit, redis } from '@devvit/web/server';
import { buildApi } from '../core/apiRoutes';
import { dayOfPost } from '../core/post';

export const api = buildApi(async () => {
  const { userId, postId } = context;
  const name = userId ? await reddit.getCurrentUsername() : undefined;
  return {
    store: redis,
    user: userId && name ? { id: userId, name } : null,
    postDay: await dayOfPost(postId),
    now: Date.now(),
  };
});
