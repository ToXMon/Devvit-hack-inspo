// Pure game rules shared by the client, the server and the unit tests.

export const COLS = 40;
export const ROWS = 56;
export const BIN = 4;
export const BIN_COLS = COLS / BIN;
export const BIN_ROWS = ROWS / BIN;
export const BIN_COUNT = BIN_COLS * BIN_ROWS;

export const WIN_PCT = 75;
export const LIVES = 3;
export const RANKED_ATTEMPTS = 3;

/** Weight every bin starts with before the community has trained the hunter. */
export const BASE_WEIGHT = 0.5;
const MIN_WEIGHT = 0.1;
const MAX_WEIGHT = 1;
/** Largest change one night of training can make to a bin, so the hunter never jumps. */
const MAX_NIGHTLY_SHIFT = 0.35;
/** A death teaches the hunter more than a cut that got through. */
const DEATH_FACTOR = 3;

export const EMPTY = 0;
export const LAND = 1;
export const TRAIL = 2;

const LAUNCH_DAY = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;

export const dayKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const dayNumber = (key: string): number =>
  Math.floor((Date.parse(`${key}T00:00:00Z`) - LAUNCH_DAY) / DAY_MS) + 1;

export const shiftDay = (key: string, days: number): string =>
  dayKey(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS);

export const seedFor = (key: string): number => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/** Small deterministic PRNG (mulberry32) so every player gets the same board. */
export const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const uniformWeights = (): number[] => new Array<number>(BIN_COUNT).fill(BASE_WEIGHT);

export const binOf = (col: number, row: number): number => {
  const bc = Math.min(BIN_COLS - 1, Math.max(0, Math.floor(col / BIN)));
  const br = Math.min(BIN_ROWS - 1, Math.max(0, Math.floor(row / BIN)));
  return br * BIN_COLS + bc;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * One night of training. The hunter moves its patrol toward the places the
 * community cut through and died in, but never more than MAX_NIGHTLY_SHIFT per bin.
 */
export const trainWeights = (prev: readonly number[], cuts: readonly number[], deaths: readonly number[]): number[] => {
  const signal = prev.map((_, i) => (cuts[i] ?? 0) + DEATH_FACTOR * (deaths[i] ?? 0));
  const peak = Math.max(0, ...signal);
  if (peak <= 0) return prev.slice();
  return prev.map((w, i) => {
    const target = MIN_WEIGHT + (MAX_WEIGHT - MIN_WEIGHT) * ((signal[i] ?? 0) / peak);
    const next = 0.5 * w + 0.5 * target;
    return clamp(clamp(next, w - MAX_NIGHTLY_SHIFT, w + MAX_NIGHTLY_SHIFT), MIN_WEIGHT, MAX_WEIGHT);
  });
};

const REGION_NAMES = [
  ['top-left corner', 'top edge', 'top-right corner'],
  ['left side', 'centre', 'right side'],
  ['bottom-left corner', 'bottom edge', 'bottom-right corner'],
] as const;

/** Where on the board most of the activity happened, as a 3x3 region. */
export const busiestRegion = (counts: readonly number[]): { name: string; share: number } | null => {
  const totals = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let all = 0;
  counts.forEach((n, i) => {
    const bc = i % BIN_COLS;
    const br = Math.floor(i / BIN_COLS);
    const rx = Math.min(2, Math.floor((bc * 3) / BIN_COLS));
    const ry = Math.min(2, Math.floor((br * 3) / BIN_ROWS));
    totals[ry * 3 + rx] = (totals[ry * 3 + rx] ?? 0) + n;
    all += n;
  });
  if (all <= 0) return null;
  let best = 0;
  totals.forEach((t, i) => {
    if (t > (totals[best] ?? 0)) best = i;
  });
  const name = REGION_NAMES[Math.floor(best / 3)]?.[best % 3] ?? 'centre';
  return { name, share: (totals[best] ?? 0) / all };
};

export const recapLine = (cuts: readonly number[], deaths: readonly number[]): string | null => {
  const cut = busiestRegion(cuts);
  const death = busiestRegion(deaths);
  if (!cut && !death) return null;
  if (cut && death && cut.name !== death.name) {
    return `${Math.round(cut.share * 100)}% of cuts came through the ${cut.name}, and most of you were caught near the ${death.name}. The hunter now patrols both.`;
  }
  const r = (cut ?? death)!;
  return `${Math.round(r.share * 100)}% of yesterday's play went through the ${r.name}. The hunter now guards it.`;
};

/** Daily board settings drawn from the seed. */
export type DayParams = {
  seed: number;
  hunterSpeed: number;
  sparks: number;
  hue: number;
};

export const dayParams = (key: string): DayParams => {
  const seed = seedFor(key);
  const r = rng(seed);
  return {
    seed,
    hunterSpeed: 8 + r() * 3,
    sparks: 1 + Math.floor(r() * 2),
    hue: Math.floor(r() * 360),
  };
};

export const score = (pct: number, won: boolean, seconds: number, livesLeft: number): number => {
  const base = Math.round(pct * 100);
  if (!won) return base;
  return base + Math.max(0, 180 - Math.floor(seconds)) * 10 + livesLeft * 500;
};
