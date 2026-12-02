import { reddit } from '@devvit/web/server';
import { dayKey, dayNumber } from '../../shared/game';
import { getPostId, getRecap, setPostId } from './store';

/** Create the post for a day, once. Returns the existing post if there is one. */
export const createDailyPost = async (day = dayKey(Date.now())) => {
  const existing = await getPostId(day);
  if (existing) return { id: existing, created: false };

  const post = await reddit.submitCustomPost({
    title: `Cutline #${dayNumber(day)}: the hunter has learned`,
    postData: { day },
    textFallback: { text: `Cutline daily board for ${day}. Open on new Reddit or the app to play.` },
  });
  await setPostId(day, post.id);

  const recap = await getRecap(day);
  if (recap) {
    await reddit.submitComment({ id: post.id, text: `**Overnight, the hunter studied you.** ${recap}` });
  }
  return { id: post.id, created: true };
};
