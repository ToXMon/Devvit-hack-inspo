# Cutline

A daily territory-cutting game for Reddit, built on Devvit Web with Phaser.

Every day the whole subreddit plays the same board. You draw lines across open ground to wall it off; reach land again and the side the hunter is not in becomes yours. Claim 75% to clear the day. If the hunter touches your unfinished line, you lose a life.

The twist: **the hunter learns from the community.** Every cut and every place a player gets caught is counted. Just after midnight UTC, a scheduled job retrains the hunter on that day's play, so tomorrow it patrols where the subreddit likes to cut. The new day's post opens with a recap of what it learned, such as "61% of cuts came through the left side. The hunter now guards it."

## How to play

- Swipe (or use the arrow keys / WASD) to move. Moving off land draws your line.
- Get back to land to close the cut and claim the pocket without a hunter in it.
- Tap (or Space) to stop while on land. You cannot stop in open ground.
- Don't cross your own line, and don't let the pink hunter or the gold sparks touch it.
- 3 ranked tries a day count toward the leaderboard, your streak and the hunter's training. Further runs are practice.

The pink glow on the board is the hunter's memory: the brighter a square, the more it watches that area today.

## How it works

| Part | Where |
| --- | --- |
| Board rules, seeding, training and recap (pure, unit tested) | `src/shared/game.ts`, `src/shared/grid.ts`, `tests/` |
| Game client (Phaser) | `src/client/scenes/Game.ts` |
| Feed splash | `src/client/splash.*` |
| API: `/api/init`, `/api/run` | `src/server/routes/api.ts` |
| Redis storage: heatmap, leaderboard, streaks, weights | `src/server/core/store.ts` |
| Nightly retraining and daily post (scheduler, `5 0 * * *`) | `src/server/routes/scheduler.ts` |
| Moderator menu: post today's board, retrain now | `src/server/routes/menu.ts` |

Training is deliberately simple and bounded: each night every board region's patrol weight moves halfway toward that day's activity (a death counts three times a cut), and never by more than 0.35, so the hunter adapts without becoming unfair.

## Develop

```bash
npm install
npm run login        # once, needs your Reddit account
npm run dev          # devvit playtest on your test subreddit
npm run test:unit    # rules tests
npm run test:types && npm run lint
```

Built from Reddit's official Devvit Phaser template (BSD-3-Clause, see `LICENSE`).
