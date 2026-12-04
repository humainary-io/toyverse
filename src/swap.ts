/**
 * Entanglement swapping: entangling two particles that never met.
 *
 * Two sources emit two pairs: A and B from x = -D/2, C and D from x = +D/2. A flies to Alice
 * at x = -D, D flies to Bob at x = +D, and B and C meet at a station at x = 0. The station makes
 * a Bell-state measurement on B and C, writes the result (the herald) into both pair objects,
 * and links the two objects. After that, Alice's particle reaches Bob's record by following the
 * link: a pointer the station wrote.
 *
 * The station may act before, between or after Alice's and Bob's measurements. Quantum mechanics
 * gives the same joint statistics in every order, and so does the toy: each operation samples
 * from what it can see. A station that acts last reads both records from its past and writes a
 * herald correlated with them, and every read stays inside the light cone.
 */

import { SINGLET_STRATEGY } from './backends.js';
import { Host, type HostOptions, POINTER_BITS } from './host.js';
import { type Bit, coin, flip, xor } from './rng.js';
import { type Event, D, at } from './spacetime.js';

/** The four Bell states, indexed by herald. */
export const BELL_STATES = ['Ψ⁻', 'Ψ⁺', 'Φ⁻', 'Φ⁺'] as const;
export type Herald = 0 | 1 | 2 | 3;

/** E = P(same) − P(different) for the raw outcomes of a pair in Bell state k, settings α and δ in one plane. */
export function bellCorrelation ( k: Herald, alpha: number, delta: number ): number {
  switch ( k ) {
    case 0:
      return -Math.cos ( alpha - delta );
    case 1:
      return -Math.cos ( alpha + delta );
    case 2:
      return Math.cos ( alpha + delta );
    case 3:
      return Math.cos ( alpha - delta );
  }
}

/**
 * How Bob's record is read for each herald under the singlet strategy. Reflecting his angle
 * swaps his two settings, so it relabels his question; flipping inverts his answer.
 */
export const HERALD_CORRECTION: Readonly<Record<Herald, { readonly reflect: boolean; readonly flip: boolean }>> = {
  0: { reflect: false, flip: false },
  1: { reflect: true, flip: false },
  2: { reflect: true, flip: true },
  3: { reflect: false, flip: true },
};

export const SWAP_SOURCE_LEFT: Event = at ( 0, -D / 2 );
export const SWAP_SOURCE_RIGHT: Event = at ( 0, D / 2 );
/** Tick at which all four particles reach Alice, the station and Bob. */
export const SWAP_ARRIVAL = D / 2;

export interface SwapOptions {
  /** Tick of the station's Bell-state measurement. Default: on arrival. */
  readonly stationTick?: number;
  /** Ticks of Alice's and Bob's measurements. Default: one tick after arrival. */
  readonly aliceTick?: number;
  readonly bobTick?: number;
  readonly trace?: boolean;
}

export type SwapActor = 'Alice' | 'Bob' | 'Station';

export interface SwapResult {
  readonly x: Bit;
  readonly y: Bit;
  /** Answers under the singlet strategy, before any correction. */
  readonly a: Bit;
  readonly b: Bit;
  readonly herald: Herald;
  /** The round wins with the answers as given. */
  readonly rawWin: boolean;
  /** The round wins once the herald's correction is applied to Bob's record. */
  readonly win: boolean;
  /** Host order of the three operations. */
  readonly order: readonly SwapActor[];
  readonly foldBits: number;
  readonly trace: Host['trace'];
  readonly left: number;
  readonly right: number;
}

function measureEnd ( host: Host, mine: number, theta: number, when: Event, who: 'Alice' | 'Bob' ): Bit {
  let out: Bit | null = null;
  if ( host.sees ( mine, 'herald', when ) ) {
    const k = host.read<Herald> ( mine, 'herald', when, who );
    const link = host.read<number> ( mine, 'link', when, who );
    if ( host.sees ( link, 'theta', when ) ) {
      const theirs = host.read<number> ( link, 'theta', when, who );
      const theirOut = host.read<Bit> ( link, 'out', when, who );
      const same = host.rng () < ( 1 + bellCorrelation ( k, theta, theirs ) ) / 2;
      out = same ? theirOut : flip ( theirOut );
    }
  }
  if ( out === null ) out = coin ( host.rng );
  host.write ( mine, 'theta', host.quantize ( theta ), host.angleBits, when, who );
  host.write ( mine, 'out', out, 1, when, who );
  return out;
}

function bellMeasurement ( host: Host, left: number, right: number, when: Event ): Herald {
  let k: Herald;
  // The station needs the two records only once both ends have measured. Probing one alone could
  // make a host that refuses late reads turn down a round that needs no fold.
  const both = host.has ( left, 'theta' ) && host.has ( right, 'theta' );
  if ( both && host.sees ( left, 'theta', when ) && host.sees ( right, 'theta', when ) ) {
    const ta = host.read<number> ( left, 'theta', when, 'Station' );
    const oa = host.read<Bit> ( left, 'out', when, 'Station' );
    const td = host.read<number> ( right, 'theta', when, 'Station' );
    const od = host.read<Bit> ( right, 'out', when, 'Station' );
    const s = oa === od ? 1 : -1;
    let u = host.rng ();
    k = 3;
    for ( const j of [0, 1, 2, 3] as const ) {
      const w = ( 1 + bellCorrelation ( j, ta, td ) * s ) / 4;
      if ( u < w ) {
        k = j;
        break;
      }
      u -= w;
    }
  } else {
    k = Math.min ( 3, Math.floor ( host.rng () * 4 ) ) as Herald;
  }
  host.write ( left, 'herald', k, 2, when, 'Station' );
  host.write ( right, 'herald', k, 2, when, 'Station' );
  host.write ( left, 'link', right, POINTER_BITS, when, 'Station' );
  host.write ( right, 'link', left, POINTER_BITS, when, 'Station' );
  host.note ( { op: 'bell', who: 'Station', herald: k } );
  return k;
}

/** One round of swapping with Bell-test questions for Alice and Bob. */
export function swapRound ( host: Host, x: Bit, y: Bit, options: SwapOptions = {} ): SwapResult {
  const s = SINGLET_STRATEGY;
  const alpha = s.alice[x];
  const delta = s.bob[y];
  const foldBefore = host.foldBits;
  host.trace = options.trace ? [] : null;
  let left: number | undefined;
  let right: number | undefined;
  try {
    left = host.alloc ();
    right = host.alloc ();
    host.write ( left, 'state', 'singlet', 1, SWAP_SOURCE_LEFT, 'Source' );
    host.write ( right, 'state', 'singlet', 1, SWAP_SOURCE_RIGHT, 'Source' );

    const jobs: Array<[Event, SwapActor]> = [
      [at ( options.aliceTick ?? SWAP_ARRIVAL + 1, -D ), 'Alice'],
      [at ( options.bobTick ?? SWAP_ARRIVAL + 1, D ), 'Bob'],
      [at ( options.stationTick ?? SWAP_ARRIVAL, 0 ), 'Station'],
    ];
    for ( let i = jobs.length - 1; i > 0; i-- ) {
      const j = Math.floor ( host.rng () * ( i + 1 ) );
      [jobs[i], jobs[j]] = [jobs[j], jobs[i]];
    }
    jobs.sort ( ( p, q ) => p[0].t - q[0].t );

    let a: Bit = 0;
    let d: Bit = 0;
    let herald: Herald = 0;
    for ( const [when, who] of jobs ) {
      if ( who === 'Station' ) {
        herald = bellMeasurement ( host, left, right, when );
      } else {
        host.note ( { op: 'measure', who, knob: who === 'Alice' ? alpha : delta } );
        if ( who === 'Alice' ) a = measureEnd ( host, left, alpha, when, 'Alice' );
        else d = measureEnd ( host, right, delta, when, 'Bob' );
      }
    }

    const b = xor ( d, s.flipBob );
    const fix = HERALD_CORRECTION[herald];
    const y2 = fix.reflect ? flip ( y ) : y;
    const b2 = fix.flip ? flip ( b ) : b;
    return {
      x, y, a, b, herald,
      rawWin: ( a ^ b ) === ( x & y ),
      win: ( a ^ b2 ) === ( x & y2 ),
      order: jobs.map ( ( j ) => j[1] ),
      foldBits: host.foldBits - foldBefore,
      trace: host.trace,
      left,
      right,
    };
  } finally {
    if ( left !== undefined ) host.free ( left );
    if ( right !== undefined ) host.free ( right );
    host.trace = null;
  }
}

export interface SwapRunOptions extends SwapOptions, HostOptions {
  /** Rounds to run. Default 10,000. */
  readonly rounds?: number;
  /** Run on this host in place of a fresh one. The host options are then ignored. */
  readonly host?: Host;
}

export interface SwapSummary {
  readonly rounds: number;
  /** Win rate with the answers as given: near 50%, since A and D share nothing until sorted. */
  readonly rawWin: number;
  /** Win rate once each round is read through its herald. */
  readonly win: number;
  /** Share and win rate of each herald class. */
  readonly byHerald: ReadonlyArray<{ readonly state: string; readonly share: number; readonly win: number }>;
  readonly foldBitsPerRound: number;
}

/** Run many swapping rounds and sort them by herald. */
export function swap ( options: SwapRunOptions = {} ): SwapSummary {
  const host = options.host ?? new Host ( options );
  const rounds = options.rounds ?? 10_000;
  let raw = 0;
  let won = 0;
  let fold = 0;
  const count = [0, 0, 0, 0];
  const wins = [0, 0, 0, 0];
  for ( let i = 0; i < rounds; i++ ) {
    const r = swapRound ( host, coin ( host.rng ), coin ( host.rng ), options );
    if ( r.rawWin ) raw++;
    if ( r.win ) won++;
    count[r.herald]++;
    if ( r.win ) wins[r.herald]++;
    fold += r.foldBits;
  }
  return {
    rounds,
    rawWin: raw / rounds,
    win: won / rounds,
    byHerald: BELL_STATES.map ( ( state, k ) => ( { state, share: count[k] / rounds, win: count[k] ? wins[k] / count[k] : NaN } ) ),
    foldBitsPerRound: fold / rounds,
  };
}