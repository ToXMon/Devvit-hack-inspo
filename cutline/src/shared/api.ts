export type LeaderRow = { user: string; score: number };

export type InitResponse = {
  type: 'init';
  day: string;
  dayNumber: number;
  weights: number[];
  recap: string | null;
  username: string;
  me: { streak: number; bestToday: number; attemptsToday: number };
  community: { players: number; avgPct: number };
  leaderboard: LeaderRow[];
};

export type RunRequest = {
  day: string;
  pct: number;
  won: boolean;
  seconds: number;
  livesLeft: number;
  /** Cells of every closed cut, binned. Length BIN_COUNT. */
  cutBins: number[];
  /** Where the player was caught, binned. Length BIN_COUNT. */
  deathBins: number[];
};

export type RunResponse = {
  type: 'run';
  ranked: boolean;
  score: number;
  rank: number | null;
  streak: number;
  attemptsToday: number;
  community: { players: number; avgPct: number };
  leaderboard: LeaderRow[];
};

export type ErrorResponse = { status: 'error'; message: string };
