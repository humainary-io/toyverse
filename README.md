# Toyverse

A toy universe on a host machine, written in TypeScript. Entangled particles are two pointers to one heap object. The host audits every read against the light cone and counts the bits that cross the **fold**: the path through host memory that the world's geometry leaves out.

Toyverse is the runtime behind the booklet [*Entanglement as Aliasing*](https://williamlouth.cv/booklets/entanglement-as-aliasing/), which calls it Toy. It runs in the browser as `toy.js`, in Node as a library and a command-line report, and under a test suite. Every random draw goes through one seeded generator, so a seed fixes a run.

## The model

- **World.** One dimension of space, integer ticks, light speed of one cell per tick. A source at x = 0 emits a pair at tick 0; Alice sits at x = −10 and Bob at x = +10.
- **Host.** A heap of objects at addresses and a scheduler that runs measurements in tick order, breaking ties at random and keeping that order private.
- **Audit.** Each read compares its writer's event with its own. A writer inside the reader's past light cone gives a local read; any other read goes through the fold, and its bits are counted.
- **Backends.** Six ways to build a pair: `copy` (pass-by-value), `alias` (pass-by-reference to a singlet), `onebit` (the Toner-Bacon protocol), `leaky` (alias with the coin taken out), `pr75` (a noisy Popescu-Rohrlich box) and `pr` (a perfect one). Two more model the breaking of entanglement: `decohering(p)`, where the environment takes a third pointer and measures along the pointer basis, and `selectiveLoss()`, a local host whose detectors click according to the setting, after Gisin and Gisin (1999). One more sits below the quantum ceiling: `lopsided()`, whose fair outputs agree on three setting pairs every round and on the fourth 75% of the time. It scores S = 2.5, yet no quantum state can produce it, and information causality rules it out at depth 1.
- **Swapping.** Two pairs and a station at x = 0. The station's Bell-state measurement writes a two-bit herald and a link into both objects, and Alice's particle reaches Bob's record through the link. A station placed at tick 16 or later sits inside both future light cones and joins the pairs with local reads alone.
- **Detectors.** `efficiency` loses each particle with a fixed chance. A silent side answers 0, and the tally keeps coincidences apart from every-round scores.
- **Host limits.** `foldSpeed` sets how fast writes travel through memory, `precisionBits` sets how many bits an angle keeps when it crosses the fold, and `lateRead` chooses between answering blind and refusing when a read arrives before its write.

## Build and run

Node 22 or later.

```sh
npm install
npm run build                            # Node library and browser bundle
npm run report -- --quick --seed 7       # the full report, quick mode
npm test                                 # the test suite, a second or two
```

`npm run report` with no flags runs the full report: Bell tests, strict hosts, information causality, swapping, decoherence, loss and a host below the ceiling, at 100,000 pairs per backend and 50,000 protocol runs per depth.

## Library

Install it from GitHub. npm builds it during the install:

```sh
npm install github:humainary-io/toyverse
```

npm 12 refuses git dependencies unless the project opts in, and the install fails with `EALLOWGIT`. Add this line to the project's `.npmrc` first, so that this install and later ones such as `npm ci` can fetch the package:

```ini
allow-git=root
```

Passing `--allow-git=root` on the command works too, but only for that one command. npm 12 may also warn that it blocked the package's `prepare` script. The build has already run by then, so the warning is safe to ignore.

```ts
import { play, bell, informationCausality, BACKENDS } from '@humainary/toyverse';

const t = play('alias', { pairs: 100_000, seed: 7 });
t.winRate;          // ≈ 0.854
t.foldBitsPerPair;  // 65
```

| Export | What it does |
| --- | --- |
| `Host` | The machine: heap, audit, fold speed, precision, late-read policy, seeded generator. |
| `BACKENDS`, `copy`, `alias`, `leaky`, `oneBit`, `prBox` | The six backends, and factories for variants such as `prBox(0.9)`. |
| `decohering`, `environmentShare`, `POINTER_BASIS` | The environment as a third pointer, and the share of pairs it reaches. |
| `selectiveLoss` | The detection-loophole host: quantum coincidences with zero fold bits. |
| `lopsided` | A host below the quantum ceiling that no quantum state can produce: agreement on three setting pairs every round, and on the fourth with a given probability. |
| `swapRound`, `swap`, `bellCorrelation`, `HERALD_CORRECTION` | Entanglement swapping, one round or many, sorted by herald. |
| `runPair`, `playRound` | Run one pair with given or random questions; `trace: true` records every heap operation. |
| `timeline` | Places a traced pair on a display clock for animation. |
| `Tally` | Win rate, Bell score, each side's drift, signalling flag and fold traffic over many pairs. |
| `play`, `bell` | Many CHSH rounds; `bell` also reports a backend the host blocks. |
| `correlationCurve` | Probability of equal outcomes against the angle between settings. |
| `latencySweep` | Win rate against Bob's delay for a fold of a given speed. |
| `decoherenceSweep`, `dephasedWinRate` | Win rate against environment coupling, measured and predicted. |
| `lossSweep`, `honestLossWinRate`, `GARG_MERMIN_EFFICIENCY` | Win rate against detector efficiency, every round and coincidences, and the 82.8% threshold. |
| `informationCausality`, `icTrial` | The nested random-access-code protocol of Pawłowski et al., run on a backend's own boxes, with Bob's success pooled over the bits he chose. |
| `informationCausalityByTarget` | The same protocol scored bit by bit, as a host whose setting pairs differ needs. |
| `icReach`, `icPredicted`, `icCrossing` | The predicted reach for boxes of correlation bias E, and the depth at which it passes one bit. |
| `stateVectorLog10Bytes` | Memory a classical host needs for n entangled qubits. |
| `report` | The full report as a generator of lines. |
| `interval`, `inPastLightCone`, `reaches` | Spacetime relations. |

In the browser, `toy.js` defines the global `Toy` with the same exports.

## Layout

```
src/            the runtime
  rng.ts          seeded generator
  spacetime.ts    events, light cones, intervals
  host.ts         heap, audit, fold
  backends.ts     the six backends, decoherence, selective loss and the lopsided host
  world.ts        source, detectors, scheduler, timeline
  swap.ts         entanglement swapping
  tally.ts        scores over many pairs
  experiments.ts  Bell tests, curves, sweeps, information causality
  report.ts       the full report
  cli.ts          the command line
test/           node:test suite
```

Copyright © 2026 William David Louth. Licensed under the [MIT License](LICENSE).
