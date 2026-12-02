import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import type { ErrorResponse, InitResponse, RunRequest, RunResponse } from '../../shared/api';
import { BIN_COUNT, RANKED_ATTEMPTS, dayKey, dayNumber, score } from '../../shared/game';
import { getCommunity, getLeaderboard, getRecap, getUser, getWeights, recordRun } from '../core/store';

export const api = new Hono();

/** The day a post plays: the day it was created for, or today for older test posts. */
const postDay = (): string => {
  const d = context.postData?.day;
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : dayKey(Date.now());
};

api.get('/init', async (c) => {
  try {
    const day = postDay();
    const username = (await reddit.getCurrentUsername()) ?? 'anonymous';
    const [weights, recap, me, community, leaderboard] = await Promise.all([
      getWeights(day),
      getRecap(day),
      getUser(username, day),
      getCommunity(day),
      getLeaderboard(day),
    ]);
    return c.json<InitResponse>({
      type: 'init',
      day,
      dayNumber: dayNumber(day),
      weights,
      recap,
      username,
      me,
      community,
      leaderboard,
    });
  } catch (error) {
    console.error('init failed', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not load today’s board' }, 500);
  }
});

const cleanBins = (v: unknown): number[] | null => {
  if (!Array.isArray(v) || v.length !== BIN_COUNT) return null;
  // One run can add at most 64 cells (a whole bin is 16) per bin; anything else is noise.
  return v.map((n) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(64, Math.floor(n))) : 0));
};

api.post('/run', async (c) => {
  const body = await c.req.json<Partial<RunRequest>>();
  const day = postDay();
  const username = await reddit.getCurrentUsername();
  const cutBins = cleanBins(body.cutBins);
  const deathBins = cleanBins(body.deathBins);
  const pct = typeof body.pct === 'number' ? Math.max(0, Math.min(100, body.pct)) : null;
  const seconds = typeof body.seconds === 'number' ? Math.max(0, body.seconds) : null;
  const livesLeft = typeof body.livesLeft === 'number' ? Math.max(0, Math.min(3, Math.floor(body.livesLeft))) : 0;
  if (body.day !== day || !cutBins || !deathBins || pct === null || seconds === null) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Bad run' }, 400);
  }
  const won = body.won === true && pct >= 75;
  const runScore = score(pct, won, seconds, livesLeft);

  if (!username) {
    // Logged-out players can play, but only signed-in runs train the hunter.
    return c.json<RunResponse>({
      type: 'run',
      ranked: false,
      score: runScore,
      rank: null,
      streak: 0,
      attemptsToday: 0,
      community: await getCommunity(day),
      leaderboard: await getLeaderboard(day),
    });
  }

  const before = await getUser(username, day);
  if (before.attemptsToday >= RANKED_ATTEMPTS) {
    return c.json<RunResponse>({
      type: 'run',
      ranked: false,
      score: runScore,
      rank: null,
      streak: before.streak,
      attemptsToday: before.attemptsToday,
      community: await getCommunity(day),
      leaderboard: await getLeaderboard(day),
    });
  }

  const result = await recordRun(username, day, { score: runScore, pct, cutBins, deathBins });
  return c.json<RunResponse>({
    type: 'run',
    ranked: true,
    score: runScore,
    rank: result.rank,
    streak: result.streak,
    attemptsToday: result.attempts,
    community: await getCommunity(day),
    leaderboard: await getLeaderboard(day),
  });
});
