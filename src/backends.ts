/**
 * Backends: six ways a host can implement an entangled pair.
 *
 * Each backend creates a pair at the source and answers measurements. Pass-by-value
 * backends give each particle its own copy. Pass-by-reference backends hand both
 * particles a pointer to one heap object, and whatever the first measurement leaves
 * there, the second can read.
 */

import { type Bit, coin, flip, type Rng } from './rng.js';
import type { Host, Who } from './host.js';
import { type Event, D, TAU, at } from './spacetime.js';

/** One particle of a pair: a pointer into the heap, or a value of its own. */
export interface Particle {
  readonly side: 0 | 1;
  readonly addr?: number;
  readonly lambda?: number;
  readonly vector?: Vec3;
}

/** The two particles of a pair: Alice's, then Bob's. */
export type Pair = readonly [Particle, Particle];

/** A direction in space. */
export type Vec3 = readonly [number, number, number];

/** How the observers turn their question bits into measurement knobs. */
export interface Strategy {
  /** Alice's knob for question 0 and question 1. */
  readonly alice: readonly [number, number];
  /** Bob's knob for question 0 and question 1. */
  readonly bob: readonly [number, number];
  /** Bob reports the opposite of his raw outcome. */
  readonly flipBob: Bit;
  /** Knobs are measurement angles in radians, which a run may rotate together. */
  readonly angles: boolean;
}

/** The optimal CHSH settings for a singlet. */
export const SINGLET_STRATEGY: Strategy = {
  alice: [0, Math.PI / 2],
  bob: [Math.PI / 4, -Math.PI / 4],
  flipBob: 1,
  angles: true,
};

/** Boxes take the question bits directly. */
export const BOX_STRATEGY: Strategy = { alice: [0, 1], bob: [0, 1], flipBob: 0, angles: false };

export interface Backend {
  readonly id: string;
  readonly label: string;
  /** One line for tables and reports. */
  readonly summary: string;
  /** A sentence for readers. */
  readonly description: string;
  readonly strategy: Strategy;
  /** Fields of the shared heap object, in display order. Empty for pass-by-value. */
  readonly fields: readonly string[];
  /** Correlation bias E of the ideal backend: CHSH win rate (1 + E) / 2, Bell score S = 4E. */
  readonly bias: number;
  createPair ( host: Host, at: Event ): Pair;
  measure ( host: Host, particle: Particle, knob: number, at: Event, who: Who ): Bit;
  /** Whether the detector clicks, decided at measurement time. Omitted: it always clicks. */
  detects? ( host: Host, particle: Particle, knob: number, at: Event, who: Who ): boolean;
}

const sgn = ( v: number ): 1 | -1 => ( v >= 0 ? 1 : -1 );
const spinBit = ( s: number ): Bit => ( s === 1 ? 0 : 1 );

const dot = ( u: Vec3, v: Vec3 ): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const direction = ( theta: number ): Vec3 => [Math.sin ( theta ), 0, Math.cos ( theta )];

function unitVector ( rng: Rng ): Vec3 {
  const z = rng () * 2 - 1;
  const phi = rng () * TAU;
  const r = Math.sqrt ( 1 - z * z );
  return [r * Math.cos ( phi ), r * Math.sin ( phi ), z];
}

function addressOf ( p: Particle ): number {
  if ( p.addr === undefined ) throw new Error ( 'particle holds no pointer' );
  return p.addr;
}

/** Free what a pair points to: one shared object, or one object for each particle. */
export function freePair ( host: Host, pair: Pair ): void {
  const [pa, pb] = pair;
  if ( pa.addr !== undefined ) host.free ( pa.addr );
  if ( pb.addr !== undefined && pb.addr !== pa.addr ) host.free ( pb.addr );
}

/** Pass-by-value: the source copies a hidden angle into each particle. */
export function copy (): Backend {
  return {
    id: 'copy',
    label: 'Copy',
    summary: 'pass-by-value hidden angle',
    description: 'Pass-by-value. The source copies a hidden angle λ into each particle, and each side answers from its own copy.',
    strategy: SINGLET_STRATEGY,
    fields: [],
    bias: 0.5,
    createPair ( host ) {
      const lambda = host.rng () * TAU;
      return [{ side: 0, lambda }, { side: 1, lambda }];
    },
    measure ( host, p, theta, _at, who ) {
      const lambda = p.lambda ?? 0;
      host.note ( { op: 'own', who, key: 'λ', value: lambda } );
      const s = sgn ( Math.cos ( theta - lambda ) );
      return spinBit ( p.side === 0 ? s : -s );
    },
  };
}

export interface AliasOptions {
  /** Remove the coin: the first read always returns 0. */
  readonly deterministicFirst?: boolean;
  readonly id?: string;
  readonly label?: string;
  readonly summary?: string;
  readonly description?: string;
}

/** Pass-by-reference to a singlet. The first read returns a fair coin and records its setting. */
export function alias ( options: AliasOptions = {} ): Backend {
  const deterministic = options.deterministicFirst ?? false;
  return {
    id: options.id ?? 'alias',
    label: options.label ?? 'Alias',
    summary: options.summary ?? 'pass-by-reference singlet',
    description:
      options.description ??
      'Pass-by-reference to a singlet. The first read returns a fair coin and records its setting; the second read is skewed by both settings.',
    strategy: SINGLET_STRATEGY,
    fields: ['state', 'theta', 'out'],
    bias: Math.SQRT1_2,
    createPair ( host, at ) {
      const addr = host.alloc ();
      host.write ( addr, 'state', 'singlet', 1, at, 'Source' );
      return [{ side: 0, addr }, { side: 1, addr }];
    },
    measure ( host, p, theta, at, who ) {
      const addr = addressOf ( p );
      if ( !host.sees ( addr, 'theta', at ) ) {
        const out: Bit = deterministic ? 0 : coin ( host.rng );
        host.write ( addr, 'theta', host.quantize ( theta ), host.angleBits, at, who );
        host.write ( addr, 'out', out, 1, at, who );
        return out;
      }
      const first = host.read<number> ( addr, 'theta', at, who );
      const out = host.read<Bit> ( addr, 'out', at, who );
      const same = host.rng () < Math.sin ( ( first - theta ) / 2 ) ** 2;
      return same ? out : flip ( out );
    },
  };
}

/** The alias object with the coin taken out. */
export function leaky (): Backend {
  return alias ( {
    deterministicFirst: true,
    id: 'leaky',
    label: 'Leaky',
    summary: 'alias, deterministic first read',
    description: 'The alias object with the coin taken out: the first read always returns 0, and its setting then shapes Bob’s statistics.',
  } );
}

/** Shared hidden vectors plus one bit written by the first read: the Toner-Bacon protocol. */
export function oneBit (): Backend {
  return {
    id: 'onebit',
    label: 'One bit',
    summary: 'hidden vectors + 1 fold bit',
    description: 'Shared random vectors written at the source, plus one bit written by the first read: the Toner-Bacon protocol.',
    strategy: SINGLET_STRATEGY,
    fields: ['λ1', 'λ2', 'c'],
    bias: Math.SQRT1_2,
    createPair ( host, at ) {
      const addr = host.alloc ();
      host.write ( addr, 'λ1', unitVector ( host.rng ), 192, at, 'Source' );
      host.write ( addr, 'λ2', unitVector ( host.rng ), 192, at, 'Source' );
      return [{ side: 0, addr }, { side: 1, addr }];
    },
    measure ( host, p, theta, at, who ) {
      const addr = addressOf ( p );
      const u = direction ( theta );
      const l1 = host.read<Vec3> ( addr, 'λ1', at, who );
      const l2 = host.read<Vec3> ( addr, 'λ2', at, who );
      if ( !host.sees ( addr, 'c', at ) ) {
        const s1 = sgn ( dot ( u, l1 ) );
        const s2 = sgn ( dot ( u, l2 ) );
        host.write ( addr, 'c', s1 * s2, 1, at, who );
        return spinBit ( -s1 );
      }
      const c = host.read<number> ( addr, 'c', at, who );
      return spinBit ( sgn ( dot ( u, [l1[0] + c * l2[0], l1[1] + c * l2[1], l1[2] + c * l2[2]] ) ) );
    },
  };
}

/** A Popescu-Rohrlich box satisfying the CHSH rule with probability (1 + bias) / 2, for a bias from -1 to 1. */
export function prBox ( bias = 1 ): Backend {
  const e = Math.min ( 1, Math.max ( -1, bias ) );
  const perfect = e >= 1;
  return {
    id: perfect ? 'pr' : `pr${Math.round ( e * 100 )}`,
    label: perfect ? 'PR' : `PR ${e.toFixed ( 2 )}`,
    summary: perfect ? 'pass-by-reference PR box' : `noisy PR box, bias ${e.toFixed ( 2 )}`,
    description: perfect
      ? 'A perfect Popescu-Rohrlich box: the rule holds every round, for one bit through the fold.'
      : `A noisy Popescu-Rohrlich box: one shared bit from the source, one bit from the first read, the rule satisfied ${( ( ( 1 + e ) / 2 ) * 100 ).toFixed ( 1 )}% of the time.`,
    strategy: BOX_STRATEGY,
    fields: ['r', 'x'],
    bias: e,
    createPair ( host, at ) {
      const addr = host.alloc ();
      host.write ( addr, 'r', coin ( host.rng ), 1, at, 'Source' );
      return [{ side: 0, addr }, { side: 1, addr }];
    },
    measure ( host, p, x, at, who ) {
      const addr = addressOf ( p );
      const r = host.read<Bit> ( addr, 'r', at, who );
      if ( !host.sees ( addr, 'x', at ) ) {
        host.write ( addr, 'x', x, 1, at, who );
        return r;
      }
      let b = r ^ ( host.read<number> ( addr, 'x', at, who ) & x );
      if ( !perfect && host.rng () >= ( 1 + e ) / 2 ) b ^= 1;
      return b === 0 ? 0 : 1;
    },
  };
}

/**
 * Fair outputs that agree on three setting pairs every round and on the fourth with probability `agreement`.
 * Below the quantum ceiling, yet no quantum state gives it: perfect agreement on three pairs forces the fourth.
 */
export function lopsided ( agreement = 0.75 ): Backend {
  const p = Math.min ( 1, Math.max ( 0, agreement ) );
  const percent = Math.round ( p * 100 );
  return {
    id: 'lopsided',
    label: 'Lopsided',
    summary: `agrees on 3 pairs, ${percent}% on 1`,
    description: `Fair outputs that agree on three setting pairs every round and on the fourth ${percent}% of the time: one shared bit from the source, one bit from the first read.`,
    strategy: BOX_STRATEGY,
    fields: ['r', 'x'],
    bias: 1 - p / 2,
    createPair ( host, at ) {
      const addr = host.alloc ();
      host.write ( addr, 'r', coin ( host.rng ), 1, at, 'Source' );
      return [{ side: 0, addr }, { side: 1, addr }];
    },
    measure ( host, particle, x, at, who ) {
      const addr = addressOf ( particle );
      const r = host.read<Bit> ( addr, 'r', at, who );
      if ( !host.sees ( addr, 'x', at ) ) {
        host.write ( addr, 'x', x, 1, at, who );
        return r;
      }
      const fourth = ( host.read<number> ( addr, 'x', at, who ) & x ) === 1;
      if ( fourth && host.rng () >= p ) return flip ( r );
      return r;
    },
  };
}

/** The basis the environment measures in: the pointer basis. */
export const POINTER_BASIS = 0;

/**
 * A measurement on one particle of a two-particle object that starts as a singlet.
 * The first measurement leaves the pair split: each particle then carries its own direction.
 *
 * Only that first measurement sets the partner's direction. A later one that cannot see its own
 * (a blind read on a host with a finite fold) answers a coin and leaves the partner alone, so it
 * never overwrites a direction the partner's side wrote for itself.
 */
function measureSplit ( host: Host, addr: number, side: 0 | 1, theta: number, at: Event, who: Who ): Bit {
  const mine = side === 0 ? 'dir0' : 'dir1';
  const other = side === 0 ? 'dir1' : 'dir0';
  let spin: 1 | -1;
  if ( host.sees ( addr, mine, at ) ) {
    const phi = host.read<number> ( addr, mine, at, who );
    spin = host.rng () < Math.cos ( ( theta - phi ) / 2 ) ** 2 ? 1 : -1;
  } else {
    spin = coin ( host.rng ) === 0 ? 1 : -1;
    if ( !host.has ( addr, other ) ) {
      host.write ( addr, other, host.quantize ( theta + ( spin === 1 ? Math.PI : 0 ) ), host.angleBits, at, who );
    }
  }
  // A particle's own direction is read only on its own side, so it keeps the full float.
  host.write ( addr, mine, theta + ( spin === 1 ? 0 : Math.PI ), 64, at, who );
  return spinBit ( spin );
}

/** Probability that the environment touches at least one particle of a pair. */
export const environmentShare = ( coupling: number ): number => 1 - ( 1 - coupling ) ** 2;

/**
 * A singlet whose particles meet the environment in flight. Each meeting is a measurement
 * along the pointer basis by a third party holding its own pointer to the shared object.
 */
export function decohering ( coupling: number ): Backend {
  const p = Math.min ( 1, Math.max ( 0, coupling ) );
  const q = environmentShare ( p );
  return {
    id: `env${Math.round ( p * 100 )}`,
    label: `Alias + environment ${p.toFixed ( 2 )}`,
    summary: `singlet, environment ${p.toFixed ( 2 )}`,
    description:
      'A singlet whose particles meet the environment in flight. Each meeting is a measurement along the pointer basis by a third party with its own pointer to the object.',
    strategy: SINGLET_STRATEGY,
    fields: ['state', 'dir0', 'dir1'],
    bias: Math.SQRT1_2 * ( 1 - q / 2 ),
    createPair ( host, source ) {
      const addr = host.alloc ();
      try {
        host.write ( addr, 'state', 'singlet', 1, source, 'Source' );
        const meetings: Array<{ side: 0 | 1; when: Event }> = [];
        for ( const side of [0, 1] as const ) {
          if ( p > 0 && host.rng () < p ) {
            const t = source.t + host.rng () * D;
            const flown = t - source.t;
            meetings.push ( { side, when: at ( t, side === 0 ? source.x - flown : source.x + flown ) } );
          }
        }
        meetings.sort ( ( m1, m2 ) => m1.when.t - m2.when.t );
        for ( const m of meetings ) measureSplit ( host, addr, m.side, POINTER_BASIS, m.when, 'Environment' );
      } catch ( err ) {
        host.free ( addr );
        throw err;
      }
      return [{ side: 0, addr }, { side: 1, addr }];
    },
    measure ( host, particle, theta, when, who ) {
      return measureSplit ( host, addressOf ( particle ), particle.side, theta, when, who );
    },
  };
}

/**
 * Pass-by-value with selective loss, after Gisin and Gisin (1999). Both particles carry one hidden
 * vector. Alice always clicks. Bob clicks with probability |b · λ|, set by his own setting and the
 * vector, so the coincidences that remain reproduce the singlet with no fold at all.
 */
export function selectiveLoss (): Backend {
  return {
    id: 'lossy',
    label: 'Selective loss',
    summary: 'pass-by-value + selective loss',
    description:
      'Pass-by-value hidden vector. Bob’s detector clicks with a probability set by his own setting and the vector, so the coincidences it keeps reproduce the singlet.',
    strategy: SINGLET_STRATEGY,
    fields: [],
    bias: Math.SQRT1_2,
    createPair ( host ) {
      const vector = unitVector ( host.rng );
      return [{ side: 0, vector }, { side: 1, vector }];
    },
    detects ( host, particle, theta ) {
      if ( particle.side === 0 ) return true;
      return host.rng () < Math.abs ( dot ( direction ( theta ), particle.vector ?? [0, 0, 1] ) );
    },
    measure ( host, particle, theta, _when, who ) {
      const v = particle.vector ?? [0, 0, 1];
      host.note ( { op: 'own', who, key: 'λ', value: v } );
      const s = sgn ( dot ( direction ( theta ), v ) );
      return spinBit ( particle.side === 0 ? s : -s );
    },
  };
}

export type BackendId = 'copy' | 'alias' | 'onebit' | 'leaky' | 'pr75' | 'pr';

/** The six backends of the booklet, in its order. */
export const BACKENDS: Readonly<Record<BackendId, Backend>> = {
  copy: copy (),
  alias: alias (),
  onebit: oneBit (),
  leaky: leaky (),
  pr75: prBox ( 0.75 ),
  pr: prBox ( 1 ),
};

export const BACKEND_IDS = Object.keys ( BACKENDS ) as BackendId[];

/** Resolve an id or pass a backend through. */
export function backend ( b: Backend | BackendId ): Backend {
  return typeof b === 'string' ? BACKENDS[b] : b;
}