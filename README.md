# Adaptive NPCs

An API that lets a game's NPCs learn how each person plays, while they play. A game describes itself once, reports what happens during a match, and gets back new NPC behaviour as the match goes on.

We built it in six and a half hours at the Gemini 4 NYC Hackathon (Cerebral Valley and Google DeepMind) on 21 November 2026, where it won **1st place** and **Best Use of Managed Agents** out of 141 projects.

**[Play it in your browser](https://www.weilunlee.com/projects/adaptive-npcs/)** | [One-minute demo video](https://www.youtube.com/watch?v=tLgkbpmL-qo)

The game needs a laptop with a webcam. No webcam works too, since Space swings the racket.

![Mid-match in the tennis demo](docs/screenshots/tennis-strategy-update.jpg)
*Mid-match in the tennis demo. The left panel shows what Gemini saw the player do, and the right panel shows how the opponent is changing because of it.*

## Why we built it

Game developers spend a lot of time hand-tuning NPC behaviour. They write rules and weights for every enemy, and the enemy then plays the same way against everyone. Once players learn the pattern, they get bored.

We wanted NPCs that notice each player's habits and change their plan to make those habits stop working, without the developer writing any of those rules.

## How it works

![Two loops update the NPC's behaviour](docs/screenshots/two-loops.jpg)

Two loops run next to the game:

- The **fast loop** runs on Gemini's Decisions API. Every second or two it reads the game's events and the webcam frames, and keeps a live profile of the player, like how often they hit to the right or stay deep.
- The **slow loop** runs on Gemini 4 Neon. Every 15 to 20 seconds it takes that profile, rewrites the NPC's strategy as a set of if/then rules, and explains the change in plain English.
- The game picks every NPC move itself, from the newest rules it has. The model calls run in the background, and a new strategy goes in between points.

Before any match, **Gemini 4 Carbon** runs once at setup. It reads the game's description, writes the questions the fast loop asks about each player, and playtests the game with no screen to learn which NPC move works against which kind of player.

How deep the slow loop goes depends on how long the game can wait, which the developer states in the setup. Tennis can only wait about 20 seconds, so it gets one quick Neon call each time. A game with a long break gets a **managed agent** on Neon instead. It writes several rule sets, tests each one in a sandbox and keeps the best, and a hook blocks any rule set that hasn't passed its test.

<p>
  <img src="docs/screenshots/tennis-live-rally.jpg" width="49%" alt="A live rally, with the player's habits scored on the left">
  <img src="docs/screenshots/tennis-second-update.jpg" width="49%" alt="A later update, where the opponent aims at the player's forehand">
</p>

*Left: a live rally, with the Decisions API scoring the player's habits. Right: a few points later, Neon has rewritten the plan again and now aims at the player's forehand.*

## One API for any game

Tennis was the live demo, played with a real racket sensor and a webcam. We also plugged a CS:GO-style shooter into the same API. Both games use the same messages and the same server code, and only their setup files differ.

![The same API in a CS:GO-style shooter](docs/screenshots/csgo-adapted.jpg)
*In the shooter, the enemy squad noticed the player keeps going left, so it started watching the left flank.*

A game's setup names its NPCs, the decisions they make and their options, the events it will report, and how long it can wait for an update. Then the game connects and calls `pick` wherever an NPC makes a choice:

```js
import { Client } from "./agents/sdk/js/client.js";

const client = new Client(setup);
await client.connect();
client.startRound();
const [shot, byRule] = client.pick("opponent", "shot_type", ["topspin", "flat", "slice", "dropshot", "lob"]);
```

The full contract is in [agents/docs/api.md](agents/docs/api.md), and [agents/docs/examples.md](agents/docs/examples.md) walks through both games' setup files.

## What's in this repo

| Folder | What it holds |
| --- | --- |
| [agents/](agents/) | The API: the server, the Python and JavaScript SDKs, the side panels, docs and tests |
| [client/](client/) | The tennis game (React, Three.js, Vite), with racket and webcam input |
| [shared/](shared/) | The message types the game and the API share |
| [blender/](blender/) | The 3D stadium and player models |

To run it yourself, see [agents/docs/running.md](agents/docs/running.md).

## Team

Felix Lee and Gavin Wong built the agent system. Akhil Mattaparthi and Ethan Zhang built the game and the demo.
