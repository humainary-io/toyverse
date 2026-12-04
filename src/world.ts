/**
 * The world: the source, two detectors, and the scheduler that runs one pair.
 *
 * The source sits at x = 0 and emits a pair at tick 0. The particles fly apart at light
 * speed and reach Alice at x = -D and Bob at x = +D at tick D. Bob may measure later.
 * The scheduler runs measurements in tick order and breaks ties at random, so the
 * order of simultaneous events stays private to the host.
 */

import { type Backend, type BackendId, type Particle, backend, freePair } from './backends.js';
import type { Host, TraceEntry } from './host.js';
import { type Bit, coin, xor } from './rng.js';
import { type Event, D, TAU, at } from './spacetime.js';

export { D };

export const SOURCE: Event = at ( 0, 0 );
export const ALICE: Event = at ( D, -D );

/** Bob's measurement event, `delay` ticks after Alice's. */
export const bobAt = ( delay = 0 ): Event => at ( D + delay, D );

/** Ticks a fold of the given speed needs to carry a write from Alice to Bob. */
export const foldArrival = ( foldSpeed: number ): number => ( foldSpeed === Infinity ? 0 : ( 2 * D ) / foldSpeed );

export type Side = 'Alice' | 'Bob';

export interface PairOptions {
  /** Ticks between Alice's measurement and Bob's. */
  readonly delay?: number;
  /** Rotate both measurement angles by one random angle (singlet backends only). */
  readonly rotate?: boolean;
  /** Record the pair's history. */
  readonly trace?: boolean;
  /** Probability that each particle reaches its detector and clicks, independent of the settings. Default 1. */
  readonly efficiency?: number;
}

export interface PairResult {
  /** Questions. */
  readonly x: Bit;
  readonly y: Bit;
  /** Answers, as reported in the CHSH game. A side whose detector stays silent answers 0. */
  readonly a: Bit;
  readonly b: Bit;
  /** Bob's raw outcome, before his strategy's flip; 0 when his detector stays silent. */
  readonly rawBob: Bit;
  /** Each detector clicked. */
  readonly clickA: boolean;
  readonly clickB: boolean;
  /** Both detectors clicked. */
  readonly coincidence: boolean;
  /** The round satisfies a ⊕ b = x ∧ y, counting every round. */
  readonly win: boolean;
  /** The side the host ran first. */
  readonly first: Side;
  readonly delay: number;
  readonly knobA: number;
  readonly knobB: number;
  readonly angles: boolean;
  /** Address of the shared object, for pass-by-reference backends. */
  readonly addr?: number;
  /** Hidden angle, for pass-by-value backends. */
  readonly lambda?: number;
  /** Bits this pair read through the fold. */
  readonly foldBits: number;
  readonly trace: readonly TraceEntry[] | null;
}

/** One side's turn: its outcome, or null when its particle is lost or its detector stays silent. */
function turn ( host: Host, be: Backend, p: Particle, knob: number, when: Event, who: Side, arrives: boolean ): Bit | null {
  if ( !arrives || ( be.detects && !be.detects ( host, p, knob, when, who ) ) ) {
    host.note ( { op: 'lost', who } );
    return null;
  }
  host.note ( { op: 'measure', who, knob } );
  return be.measure ( host, p, knob, when, who );
}

/** Run one pair with the given questions. */
export function runPair ( host: Host, b: Backend | BackendId, x: Bit, y: Bit, options: PairOptions = {} ): PairResult {
  const be = backend ( b );
  const s = be.strategy;
  const delay = options.delay ?? 0;
  const phi = options.rotate && s.angles ? host.rng () * TAU : 0;
  const knobA = s.alice[x] + phi;
  const knobB = s.bob[y] + phi;
  const foldBefore = host.foldBits;
  host.trace = options.trace ? [] : null;
  try {
    const pair = be.createPair ( host, SOURCE );
    const [pa, pb] = pair;
    const bob = bobAt ( delay );
    // Drawn for every pair, tied or not, so the draws that follow do not depend on the delay.
    const tieBreak: Side = host.rng () < 0.5 ? 'Bob' : 'Alice';
    const first: Side = bob.t === ALICE.t ? tieBreak : bob.t > ALICE.t ? 'Alice' : 'Bob';

    const efficiency = options.efficiency ?? 1;
    let arrivesA = true;
    let arrivesB = true;
    if ( efficiency < 1 ) {
      arrivesA = host.rng () < efficiency;
      arrivesB = host.rng () < efficiency;
    }
    let outA: Bit | null;
    let outB: Bit | null;
    try {
      if ( first === 'Alice' ) {
        outA = turn ( host, be, pa, knobA, ALICE, 'Alice', arrivesA );
        outB = turn ( host, be, pb, knobB, bob, 'Bob', arrivesB );
      } else {
        outB = turn ( host, be, pb, knobB, bob, 'Bob', arrivesB );
        outA = turn ( host, be, pa, knobA, ALICE, 'Alice', arrivesA );
      }
    } finally {
      freePair ( host, pair );
    }

    const a = outA ?? 0;
    const bb = outB === null ? 0 : xor ( outB, s.flipBob );
    return {
      x, y, a, b: bb,
      rawBob: outB ?? 0,
      clickA: outA !== null,
      clickB: outB !== null,
      coincidence: outA !== null && outB !== null,
      win: ( a ^ bb ) === ( x & y ),
      first,
      delay,
      knobA,
      knobB,
      angles: s.angles,
      addr: pa.addr,
      lambda: pa.lambda,
      foldBits: host.foldBits - foldBefore,
      trace: host.trace,
    };
  } finally {
    host.trace = null;
  }
}

/** Run one pair with random questions. */
export function playRound ( host: Host, b: Backend | BackendId, options: PairOptions = {} ): PairResult {
  return runPair ( host, b, coin ( host.rng ), coin ( host.rng ), options );
}

/** A trace entry placed on a display clock, for animation. */
export interface TimedEntry {
  readonly entry: TraceEntry;
  /** Display time in ticks. */
  readonly at: number;
}

export interface Timeline {
  readonly entries: readonly TimedEntry[];
  /** Display time of each measurement. */
  readonly alice: number;
  readonly bob: number;
  /** Display time at which the pair has fully played out. */
  readonly end: number;
}

/**
 * Lay a traced pair on a display clock. Simultaneous measurements are staggered in the
 * host's order, so a viewer can follow which side ran first.
 */
export function timeline ( r: PairResult, stagger = 1.6, tail = 5 ): Timeline {
  const tick: Record<Side, number> = { Alice: D, Bob: D + r.delay };
  const second: Side = r.first === 'Alice' ? 'Bob' : 'Alice';
  const shown: Record<Side, number> = { Alice: 0, Bob: 0 };
  shown[r.first] = tick[r.first];
  shown[second] = tick[second] === tick[r.first] ? tick[second] + stagger : tick[second];
  const entries = ( r.trace ?? [] ).map ( ( entry ) => ( { entry, at: entry.who === 'Alice' || entry.who === 'Bob' ? shown[entry.who] : 0 } ) );
  return { entries, alice: shown.Alice, bob: shown.Bob, end: Math.max ( shown.Alice, shown.Bob ) + tail };
}