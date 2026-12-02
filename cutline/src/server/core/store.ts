import { redis } from '@devvit/web/server';
import { BIN_COUNT, recapLine, shiftDay, trainWeights, uniformWeights } from '../../shared/game';
import type { LeaderRow } from '../../shared/api';

const k = {
  weights: (day: string) => `weights:${day}`,
  recap: (day: string) => `recap:${day}`,
  cuts: (day: string) => `heat:${day}:cut`,
  deaths: (day: string) => `heat:${day}:death`,
  board: (day: string) => `lb:${day}`,
  stats: (day: string) => `stats:${day}`,
  attempts: (day: string) => `attempts:${day}`,
  user: (name: string) => `user:${name}`,
  post: (day: string) => `post:${day}`,
};

const toBins = (hash: Record<string, string>): number[] => {
  const bins = new Array<number>(BIN_COUNT).fill(0);
  for (const [field, value] of Object.entries(hash)) {
    const i = Number(field);
    if (Number.isInteger(i) && i >= 0 && i < BIN_COUNT) bins[i] = Number(value) || 0;
  }
  return bins;
};

export const getWeights = async (day: string): Promise<number[]> => {
  const raw = await redis.get(k.weights(day));
  if (!raw) return uniformWeights();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === BIN_COUNT && parsed.every((n) => typeof n === 'number')) {
      return parsed;
    }
  } catch {
    // fall through to the untrained hunter
  }
  return uniformWeights();
};

export const getRecap = async (day: string): Promise<string | null> => (await redis.get(k.recap(day))) ?? null;

export const getHeat = async (day: string) => {
  const [cuts, deaths] = await Promise.all([redis.hGetAll(k.cuts(day)), redis.hGetAll(k.deaths(day))]);
  return { cuts: toBins(cuts), deaths: toBins(deaths) };
};

export const getCommunity = async (day: string) => {
  const stats = await redis.hGetAll(k.stats(day));
  const players = Number(stats.players ?? 0);
  const pctSum = Number(stats.pctSum ?? 0);
  return { players, avgPct: players > 0 ? pctSum / players : 0 };
};

export const getLeaderboard = async (day: string): Promise<LeaderRow[]> => {
  const rows = await redis.zRange(k.board(day), 0, 9, { by: 'rank', reverse: true });
  return rows.map((r) => ({ user: r.member, score: r.score }));
};

export const getUser = async (name: string, day: string) => {
  const [u, attempts, best] = await Promise.all([
    redis.hGetAll(k.user(name)),
    redis.hGet(k.attempts(day), name),
    redis.zScore(k.board(day), name),
  ]);
  const yesterday = shiftDay(day, -1);
  const last = u.lastDay;
  const streak = last === day || last === yesterday ? Number(u.streak ?? 0) : 0;
  return { streak, attemptsToday: Number(attempts ?? 0), bestToday: best ?? 0 };
};

/** Record one ranked attempt. Returns the updated streak. */
export const recordRun = async (
  name: string,
  day: string,
  run: { score: number; pct: number; cutBins: number[]; deathBins: number[] }
): Promise<{ attempts: number; streak: number; rank: number | null }> => {
  const attempts = await redis.hIncrBy(k.attempts(day), name, 1);

  const writes: Promise<unknown>[] = [];
  run.cutBins.forEach((n, i) => {
    if (n > 0) writes.push(redis.hIncrBy(k.cuts(day), String(i), n));
  });
  run.deathBins.forEach((n, i) => {
    if (n > 0) writes.push(redis.hIncrBy(k.deaths(day), String(i), n));
  });

  const prevBest = await redis.zScore(k.board(day), name);
  if (prevBest === undefined || run.score > prevBest) {
    writes.push(redis.zAdd(k.board(day), { member: name, score: run.score }));
  }

  // Streak and the community meter count a player once per day.
  const u = await redis.hGetAll(k.user(name));
  let streak = Number(u.streak ?? 0);
  if (u.lastDay !== day) {
    streak = u.lastDay === shiftDay(day, -1) ? streak + 1 : 1;
    writes.push(redis.hSet(k.user(name), { lastDay: day, streak: String(streak) }));
    writes.push(redis.hIncrBy(k.stats(day), 'players', 1));
    writes.push(redis.hIncrBy(k.stats(day), 'pctSum', Math.round(run.pct)));
  }
  await Promise.all(writes);

  const rank = await redis.zRank(k.board(day), name);
  const size = await redis.zCard(k.board(day));
  return { attempts, streak, rank: rank === undefined ? null : size - rank };
};

/**
 * Train tomorrow's hunter from one day of community play and write the recap.
 * `from` is the day whose play is read; `to` is the day the new hunter plays.
 */
export const trainHunter = async (from: string, to: string): Promise<{ recap: string | null }> => {
  const [prev, heat] = await Promise.all([getWeights(from), getHeat(from)]);
  const next = trainWeights(prev, heat.cuts, heat.deaths);
  const recap = recapLine(heat.cuts, heat.deaths);
  await redis.set(k.weights(to), JSON.stringify(next));
  if (recap) await redis.set(k.recap(to), recap);
  return { recap };
};

export const getPostId = async (day: string) => redis.get(k.post(day));
export const setPostId = async (day: string, id: string) => redis.set(k.post(day), id);
