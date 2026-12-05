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
      // If Reddit will not post for the player, the app posts it instead,
      // with the player's name on the first line.
      const posted = await reddit
        .submitComment({ id: target, text, runAs: 'USER' })
        .catch(async (error: unknown) => {
          console.error(`Comment as player failed: ${String(error)}`);
          return reddit.submitComment({
            id: target,
            text: name
              ? `u/${name} reports:

${text}`
              : text,
            runAs: 'APP',
          });
        });
      // Where Reddit posts it from the app's account instead, the comment
      // says whose it is, so it never reads as the app talking about itself.
      if (name && posted.authorName !== name && !posted.body.startsWith('u/')) {
        await posted
          .edit({
            text: `u/${name} reports:

${text}`,
          })
          .catch((error: unknown) => {
            console.error(`Naming a shared comment failed: ${String(error)}`);
          });
      }
    },
  };
});
