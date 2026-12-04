/**
 * Toy: a toy universe on a host machine.
 *
 * Entangled particles are two pointers to one heap object. The host audits every read
 * against the light cone and counts the bits that cross the fold. The experiments
 * reproduce the Bell-test results of the booklet Entanglement as Aliasing.
 */

export const VERSION = '0.2.0';

export { type Rng, type Bit, mulberry32, freshSeed, coin } from './rng.js';
export { C, type Event, at, type Interval, interval, inPastLightCone, reaches } from './spacetime.js';
export {
  BELL_STATES,
  type Herald,
  bellCorrelation,
  HERALD_CORRECTION,
  SWAP_SOURCE_LEFT,
  SWAP_SOURCE_RIGHT,
  SWAP_ARRIVAL,
  type SwapOptions,
  type SwapActor,
  type SwapResult,
  swapRound,
  type SwapRunOptions,
  type SwapSummary,
  swap,
} from './swap.js';
export { Host, type HostOptions, type LateRead, type Who, type TraceEntry, FoldViolation, hex } from './host.js';
export {
  type Backend,
  type BackendId,
  type Particle,
  type Pair,
  type Strategy,
  type Vec3,
  type AliasOptions,
  SINGLET_STRATEGY,
  BOX_STRATEGY,
  BACKENDS,
  BACKEND_IDS,
  backend,
  copy,
  alias,
  leaky,
  oneBit,
  prBox,
  lopsided,
  decohering,
  selectiveLoss,
  environmentShare,
  POINTER_BASIS,
} from './backends.js';
export {
  D,
  SOURCE,
  ALICE,
  bobAt,
  foldArrival,
  type Side,
  type PairOptions,
  type PairResult,
  runPair,
  playRound,
  type TimedEntry,
  type Timeline,
  timeline,
} from './world.js';
export { Tally } from './tally.js';
export {
  type PlayOptions,
  play,
  type BellSummary,
  bell,
  QUANTUM_WIN,
  dephasedWinRate,
  decoherenceSweep,
  GARG_MERMIN_EFFICIENCY,
  honestLossWinRate,
  lossSweep,
  type CurveOptions,
  correlationCurve,
  type SweepOptions,
  latencySweep,
  h2,
  type IcResult,
  icTrial,
  type IcOptions,
  informationCausality,
  type IcTargetResult,
  informationCausalityByTarget,
  icReach,
  icPredicted,
  icCrossing,
  stateVectorLog10Bytes,
} from './experiments.js';
export { type ReportOptions, report } from './report.js';