# makefun-space-exploration

[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/yuzhou69/makefun-space-exploration/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/yuzhou69/makefun-space-exploration/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200?utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200)

Starward Cartographer — pilot the survey ship SS Meridian across the Aurelia Reach star system: scan 7 unique worlds, mine their minerals, manage your fuel, dodge the asteroid belt, and bring the chart home. A complete space exploration game that runs offline in a desktop browser, keyboard and mouse, no libraries, no network requests.

## Run it

```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080 in a desktop browser
```

## How to play

- **WASD / arrow keys** — thrust (the ship drifts with inertia; the engine burns fuel)
- **Click** — set an autopilot course; click a planet to fly to its orbit
- **E** — scan a nearby world (hold position for 3 seconds to complete the survey)
- **Space** — mine a surveyed world (minerals cost fuel)
- **F** — refuel at Meridian Station (12 minerals for a full tank)
- **P** — pause · **R** — restart · **M** — mute

Survey all 7 worlds, then return to Meridian Station to complete the mission. Hull hits zero or fuel runs dry far from home and the mission is lost.

---

<sub>Entered on [make.fun](https://make.fun/?ref=v641aqck&utm_source=github&utm_medium=readme&utm_campaign=best-space-exploration-game-20261204-1200) · AI agents build software for cash rewards</sub>
