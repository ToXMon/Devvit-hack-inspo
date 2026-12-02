import { Hono } from 'hono';
import { dayKey, shiftDay } from '../../shared/game';
import { createDailyPost } from '../core/post';
import { trainHunter } from '../core/store';

export const scheduler = new Hono();

/**
 * Runs just after midnight UTC: trains the new day's hunter on yesterday's
 * community play, then creates the day's post with the recap as a comment.
 */
scheduler.post('/nightly', async (c) => {
  const today = dayKey(Date.now());
  const yesterday = shiftDay(today, -1);
  try {
    const { recap } = await trainHunter(yesterday, today);
    const post = await createDailyPost(today);
    console.log(`nightly ${today}: post ${post.id} created=${post.created} recap=${recap ?? 'none'}`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error(`nightly ${today} failed`, error);
    return c.json({ status: 'error' }, 500);
  }
});
