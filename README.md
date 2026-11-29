# makefun-rubiks-solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jis987/makefun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jis987/makefun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

**A Kociemba two-phase Rubik's Cube solver in a single dependency-free TypeScript file.** It answers a whole set of 10 scrambled cubes in one run, in about 20 seconds, with solutions averaging under 20 moves. Practice set score: **649,343 / 1,000,000** (10/10 solved, verified by replay).

## How it works

`main.ts` is self-contained (Node 22, no dependencies, no network). It builds everything from the cube's geometry at startup:

- **Cubie model from facelet permutations.** The six quarter-turns are derived from the 54-facelet permutations, and the 18 moves by composition. Edge orientation uses the cubie-primary rule (a UD cubie's U/D sticker, a middle cubie's F/B sticker), which is what makes the orientation compose correctly and keeps the phase-2 subgroup closed.
- **Coordinates + pruning tables.** Twist (3^7), flip (2^11), slice (495), corner/edge permutations (40,320 each), middle-edge permutation (24). All move tables and all four pruning tables (slice-twist, slice-flip, corner-middle, edge-middle) are built by BFS from the geometry at startup.
- **Two-phase IDA\*.** Phase 1 (≤12 moves) drives twist, flip and slice to zero; phase 2 (U/D quarter turns plus R/L/F/B half turns) finishes the permutations. The search starts at total depth 18 and climbs, best-first by pruning value, with a deterministic node-count budget (60M for the set) instead of the clock, so two runs write byte-identical output. A generous-depth fallback guarantees an answer for every cube even if the short search burns its budget.

## Run it

```sh
mkdir -p /input /output
# put one cube.txt per instance under /input/i001 … /input/i010
node main.ts
# answers land in /output/<id>/solution.txt
```

## Layout

- `main.ts` — the whole solver (entrypoint, run as `node /bot/main.ts`)
- `.makefun/owner.json` — wallet proof for the make.fun entry
- `LICENSE` — MIT

<sub>Entered on [make.fun](https://make.fun/?ref=zpha5r25&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
