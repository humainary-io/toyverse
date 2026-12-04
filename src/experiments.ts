/**
 * Experiments: the measurements the booklet reports.
 *
 * Each experiment builds its own host from HostOptions, or uses the one it is given,
 * so a seed reproduces it exactly.
 */

import { type Backend, type BackendId, type Pair, type Particle, backend, decohering, environmentShare, freePair } from './backends.js';
import { FoldViolation, Host, type HostOptions } from './host.js';
import { type Bit, coin, xor } from './rng.js';
import { Tally } from './tally.js';
import { type Event, TAU } from './spacetime.js';
import { ALICE, SOURCE, type Side, bobAt, playRound } from './world.js';

export interface PlayOptions extends HostOptions {
  /** Pairs to run. Default 10,000. */
  readonly pairs?: number;
  /** Ticks between Alice's measurement and Bob's. */
  readonly delay?: number;
  /** Rotate both settings by one random angle per pair. */
  readonly rotate?: boolean;
  /** Run on this host in place of a fresh one. The host options are then ignored. */
  readonly host?: Host;
  /** Probability that each particle reaches its detector and clicks. Default 1. */
  readonly efficiency?: number;
}

/** Play many CHSH rounds with random questions and tally them. */
export function play ( b: Backend | BackendId, options: PlayOptions = {}, tally: Tally = new Tally () ): Tally {
  const host = options.host ?? new Host ( options );
  const be = backend ( b );
  const pairs = options.pairs ?? 10_000;
  const pairOptions = { delay: options.delay ?? 0, rotate: options.rotate ?? false, efficiency: options.efficiency ?? 1 };
  for ( let i = 0; i < pairs; i++ ) tally.add ( playRound ( host, be, pairOptions ) );
  return tally;
}

export interface BellSummary {
  readonly backend: string;
  readonly pairs: number;
  /** The host refused a read: the backend needs the fold this run forbids. */
  readonly blocked: boolean;
  readonly win: number;
  readonly bellScore: number;
  /** Shift in Bob's statistics with Alice's question. */
  readonly drift: number;
  /** Shift in Alice's statistics with Bob's question. */
  readonly aliceDrift: number;
  /** Either drift stands above the noise. */
  readonly signals: boolean;
  readonly foldBitsPerPair: number;
}

/** A Bell test: win rate, Bell score, each side's drift and fold traffic. */
export function bell ( b: Backend | BackendId, options: PlayOptions = {} ): BellSummary {
  const be = backend ( b );
  try {
    const t = play ( be, options );
    return {
      backend: be.id, pairs: t.n, blocked: false,
      win: t.winRate, bellScore: t.bellScore, drift: t.drift, aliceDrift: t.aliceDrift, signals: t.signals,
      foldBitsPerPair: t.foldBitsPerPair,
    };
  } catch ( err ) {
    if ( !( err instanceof FoldViolation ) ) throw err;
    return { backend: be.id, pairs: 0, blocked: true, win: NaN, bellScore: NaN, drift: NaN, aliceDrift: NaN, signals: false, foldBitsPerPair: NaN };
  }
}

export interface CurveOptions extends HostOptions {
  /** Angle step in degrees, above 0. Default 10. */
  readonly stepDeg?: number;
  /** Pairs per angle. Default 600. */
  readonly pairs?: number;
}

/** Measure one particle as runPair does: null when the backend's loss model leaves the detector silent. */
function detect ( host: Host, be: Backend, p: Particle, knob: number, at: Event, who: Side ): Bit | null {
  if ( be.detects && !be.detects ( host, p, knob, at, who ) ) return null;
  return be.measure ( host, p, knob, at, who );
}

/**
 * How often both raw outcomes agree, against the angle between the settings, from 0° to 180°,
 * over the rounds in which both detectors click. Quantum mechanics predicts sin²(Δ/2); the best
 * shared plan gives Δ/π.
 */
export function correlationCurve ( b: Backend | BackendId, options: CurveOptions = {} ): Array<{ deg: number; same: number }> {
  const be = backend ( b );
  if ( !be.strategy.angles ) throw new Error ( `${be.id} takes bits, so it has no angle curve` );
  const host = new Host ( options );
  const step = options.stepDeg ?? 10;
  if ( !( step > 0 ) ) throw new RangeError ( `stepDeg must be above 0, got ${step}` );
  const pairs = options.pairs ?? 600;
  const bob = bobAt ( 0 );
  const out: Array<{ deg: number; same: number }> = [];
  for ( let deg = 0; deg <= 180; deg += step ) {
    const delta = ( deg * Math.PI ) / 180;
    let same = 0;
    let coincidences = 0;
    for ( let i = 0; i < pairs; i++ ) {
      const phi = host.rng () * TAU;
      const pair = be.createPair ( host, SOURCE );
      const [pa, pb] = pair;
      let oa: Bit | null;
      let ob: Bit | null;
      if ( host.rng () < 0.5 ) {
        oa = detect ( host, be, pa, phi, ALICE, 'Alice' );
        ob = detect ( host, be, pb, phi + delta, bob, 'Bob' );
      } else {
        ob = detect ( host, be, pb, phi + delta, bob, 'Bob' );
        oa = detect ( host, be, pa, phi, ALICE, 'Alice' );
      }
      freePair ( host, pair );
      if ( oa === null || ob === null ) continue;
      coincidences++;
      if ( oa === ob ) same++;
    }
    out.push ( { deg, same: coincidences ? same / coincidences : NaN } );
  }
  return out;
}

export interface SweepOptions extends HostOptions {
  /** Largest delay, in ticks. Default 24. */
  readonly maxDelay?: number;
  /** Pairs per delay. Default 800. */
  readonly pairs?: number;
}

/** Win rate against Bob's delay, for a host whose fold travels at `foldSpeed`. */
export function latencySweep ( b: Backend | BackendId, options: SweepOptions = {} ): Array<{ delay: number; win: number }> {
  const host = new Host ( { ...options, lateRead: 'blind' } );
  const maxDelay = options.maxDelay ?? 24;
  const pairs = options.pairs ?? 800;
  const out: Array<{ delay: number; win: number }> = [];
  for ( let delay = 0; delay <= maxDelay; delay++ ) out.push ( { delay, win: play ( b, { host, pairs, delay } ).winRate } );
  return out;
}

/* ---------- decoherence and loss ---------- */

/** CHSH win rate of the quantum pair: (1 + 1/√2) / 2. */
export const QUANTUM_WIN = ( 1 + Math.SQRT1_2 ) / 2;

/** Predicted win rate when the environment measures each particle in flight with probability `coupling`. */
export function dephasedWinRate ( coupling: number ): number {
  const q = environmentShare ( coupling );
  return ( 1 - q ) * QUANTUM_WIN + q * ( 0.5 + Math.SQRT2 / 8 );
}

/** Win rate against environment coupling, from the decohering backend. */
export function decoherenceSweep ( options: { couplings?: readonly number[]; pairs?: number } & HostOptions = {} ): Array<{ coupling: number; win: number }> {
  const couplings = options.couplings ?? [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
  const host = new Host ( options );
  return couplings.map ( ( coupling ) => ( { coupling, win: play ( decohering ( coupling ), { host, pairs: options.pairs ?? 4000 } ).winRate } ) );
}

/** Detector efficiency above which an honest quantum pair beats every shared plan, counting every round (Garg and Mermin, 1987). */
export const GARG_MERMIN_EFFICIENCY = 2 * ( Math.SQRT2 - 1 );

/** Predicted every-round win rate of the quantum pair when each detector clicks with probability `efficiency`. A silent side answers 0. */
export function honestLossWinRate ( efficiency: number ): number {
  const e = efficiency;
  return QUANTUM_WIN * e * e + 0.5 * 2 * e * ( 1 - e ) + 0.75 * ( 1 - e ) * ( 1 - e );
}

/** Win rates against detector efficiency, counting every round and counting coincidences only. */
export function lossSweep (
  b: Backend | BackendId,
  options: { efficiencies?: readonly number[]; pairs?: number } & HostOptions = {},
): Array<{ efficiency: number; win: number; coincidenceWin: number; detection: number }> {
  const efficiencies = options.efficiencies ?? [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];
  const host = new Host ( options );
  return efficiencies.map ( ( efficiency ) => {
    const t = play ( b, { host, pairs: options.pairs ?? 6000, efficiency } );
    return { efficiency, win: t.winRate, coincidenceWin: t.coincidenceWinRate, detection: t.detectionRate };
  } );
}

/* ---------- information causality ---------- */

/** Binary entropy in bits. */
export function h2 ( p: number ): number {
  return p <= 0 || p >= 1 ? 0 : -p * Math.log2 ( p ) - ( 1 - p ) * Math.log2 ( 1 - p );
}

export interface IcResult {
  readonly depth: number;
  /** Bits Alice holds: 2^depth. */
  readonly bits: number;
  /** How often Bob recovers the bit he chose. */
  readonly success: number;
  /** Bob's total reach in bits: 2^depth × (1 − h(success)). Information causality keeps it at or below 1. */
  readonly reach: number;
}

/**
 * One run of the nested random-access-code protocol of Pawłowski et al. (2009).
 * Alice holds 2^depth bits and sends one; Bob picks one bit and uses one box per level.
 * A detector that stays silent answers 0, as in the CHSH game.
 */
export function icTrial ( host: Host, b: Backend | BackendId, depth: number ): boolean {
  return icRun ( host, b, depth ).ok;
}

function icRun ( host: Host, b: Backend | BackendId, depth: number ): { readonly target: number; readonly ok: boolean } {
  const be = backend ( b );
  const s = be.strategy;
  const size = 2 ** depth;
  const data: Bit[] = [];
  for ( let i = 0; i < size; i++ ) data.push ( coin ( host.rng ) );
  const target = Math.floor ( host.rng () * size );
  const bob = bobAt ( 0 );
  let level = data;
  let open: Pair | null = null;
  const path: Array<[Pair, Bit]> = [];
  try {
    for ( let k = 1; k <= depth; k++ ) {
      const mine = Math.floor ( target / 2 ** k );
      const y: Bit = Math.floor ( target / 2 ** ( k - 1 ) ) % 2 === 0 ? 0 : 1;
      const next: Bit[] = [];
      for ( let j = 0; j < level.length / 2; j++ ) {
        open = be.createPair ( host, SOURCE );
        const x = xor ( level[2 * j], level[2 * j + 1] );
        const answer = detect ( host, be, open[0], s.alice[x], ALICE, 'Alice' ) ?? 0;
        next.push ( xor ( level[2 * j], answer ) );
        if ( j === mine ) path.push ( [open, y] );
        else freePair ( host, open );
        open = null;
      }
      level = next;
    }
    let guess: Bit = level[0];
    for ( let i = path.length - 1; i >= 0; i-- ) {
      const [pair, y] = path[i];
      const raw = detect ( host, be, pair[1], s.bob[y], bob, 'Bob' );
      guess = xor ( guess, raw === null ? 0 : xor ( raw, s.flipBob ) );
    }
    return { target, ok: guess === data[target] };
  } finally {
    if ( open ) freePair ( host, open );
    for ( const [pair] of path ) freePair ( host, pair );
  }
}

export interface IcOptions extends HostOptions {
  /** Protocol runs. Default 4,000. */
  readonly runs?: number;
}

/** Run the protocol on a backend's own boxes and measure Bob's reach, pooling his success over the bits he chose. */
export function informationCausality ( b: Backend | BackendId, depth: number, options: IcOptions = {} ): IcResult {
  const host = new Host ( options );
  const runs = options.runs ?? 4000;
  let ok = 0;
  for ( let i = 0; i < runs; i++ ) if ( icTrial ( host, b, depth ) ) ok++;
  const success = ok / runs;
  return { depth, bits: 2 ** depth, success, reach: 2 ** depth * ( 1 - h2 ( success ) ) };
}

export interface IcTargetResult {
  readonly depth: number;
  /** Bits Alice holds: 2^depth. */
  readonly bits: number;
  /** How often Bob recovers each bit, indexed by the bit he chose. */
  readonly success: readonly number[];
  /** Bob's total reach in bits, summed bit by bit: the sum of 1 − h(success) over Alice's bits. */
  readonly reach: number;
}

/**
 * Run the protocol and score each of Alice's bits on its own. The pooled reach of informationCausality equals
 * this sum only when every bit is equally hard to recover, so a host whose setting pairs differ needs this one.
 *
 * Each bit gets only runs / 2^depth of the runs, and 1 − h of a measured rate reads high on few samples: boxes
 * with no correlation at all sum to about 4^depth / (2 ln 2 × runs) in place of 0. Keep runs well above 4^depth.
 */
export function informationCausalityByTarget ( b: Backend | BackendId, depth: number, options: IcOptions = {} ): IcTargetResult {
  const host = new Host ( options );
  const runs = options.runs ?? 4000;
  const bits = 2 ** depth;
  const tries = new Array<number> ( bits ).fill ( 0 );
  const hits = new Array<number> ( bits ).fill ( 0 );
  for ( let i = 0; i < runs; i++ ) {
    const { target, ok } = icRun ( host, b, depth );
    tries[target]++;
    if ( ok ) hits[target]++;
  }
  const success = tries.map ( ( n, k ) => ( n > 0 ? hits[k] / n : 0.5 ) );
  return { depth, bits, success, reach: success.reduce ( ( sum, p ) => sum + 1 - h2 ( p ), 0 ) };
}

/**
 * Bob's reach predicted for boxes of correlation bias E, without overflow at large depth.
 * Only the size of E counts: boxes that break the rule on purpose carry as much as boxes that keep it.
 */
export function icReach ( bias: number, depth: number ): number {
  const size = Math.abs ( bias );
  const e = size ** depth;
  if ( e < 1e-4 ) return Math.pow ( 2, depth * ( 1 + 2 * Math.log2 ( size ) ) ) / ( 2 * Math.LN2 );
  return 2 ** depth * ( 1 - h2 ( ( 1 + e ) / 2 ) );
}

export function icPredicted ( bias: number, depth: number ): IcResult {
  return { depth, bits: 2 ** depth, success: ( 1 + bias ** depth ) / 2, reach: icReach ( bias, depth ) };
}

/**
 * The first depth, up to maxDepth, at which boxes of bias E break information causality, or null when none does.
 * Boxes at or below 1/√2 never do; a bias a hair above it crosses only at a depth far past the default limit.
 */
export function icCrossing ( bias: number, maxDepth = 4000 ): number | null {
  if ( 2 * bias * bias <= 1 ) return null;
  for ( let n = 1; n <= maxDepth; n++ ) if ( icReach ( bias, n ) > 1 ) return n;
  return null;
}

/* ---------- memory ---------- */

/** log10 of the bytes a classical host needs for the state vector of n entangled qubits, 16 bytes per amplitude. */
export function stateVectorLog10Bytes ( qubits: number ): number {
  return Math.log10 ( 16 ) + qubits * Math.log10 ( 2 );
}