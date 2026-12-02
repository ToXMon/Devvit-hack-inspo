import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { dayKey } from '../../shared/game';
import { createDailyPost } from '../core/post';
import { trainHunter } from '../core/store';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  try {
    const post = await createDailyPost();
    return c.json<UiResponse>(
      { navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}` },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create post' }, 400);
  }
});

/** For playtesting: retrain today's hunter from today's play without waiting for midnight. */
menu.post('/train-now', async (c) => {
  try {
    const today = dayKey(Date.now());
    const { recap } = await trainHunter(today, today);
    return c.json<UiResponse>({ showToast: recap ?? 'No play yet today, so the hunter is unchanged' }, 200);
  } catch (error) {
    console.error(`Error training: ${error}`);
    return c.json<UiResponse>({ showToast: 'Training failed' }, 400);
  }
});
