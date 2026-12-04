/**
 * The host: the machine beneath the toy world.
 *
 * A heap of objects at addresses, a source of randomness, and an audit of every read.
 * The audit compares the event that wrote a value with the event that reads it. A read
 * whose writer sits inside the reader's past light cone is local. Any other read travels
 * through the fold, and the host counts its bits.
 */

import { type Rng, freshSeed, mulberry32 } from './rng.js';
import { type Event, TAU, inPastLightCone, reaches } from './spacetime.js';

/** Who acts: the source that creates pairs, or one of the two observers. */
export type Who = 'Source' | 'Alice' | 'Bob' | 'Station' | 'Environment';

/** One line of a pair's history, recorded when tracing is on. */
export type TraceEntry =
  | { readonly op: 'measure'; readonly who: Who; readonly knob: number }
  | { readonly op: 'write'; readonly who: Who; readonly addr: number; readonly key: string; readonly value: unknown; readonly bits: number }
  | { readonly op: 'read'; readonly who: Who; readonly addr: number; readonly key: string; readonly value: unknown; readonly bits: number; readonly fold: boolean }
  | { readonly op: 'own'; readonly who: Who; readonly key: string; readonly value: unknown }
  | { readonly op: 'lost'; readonly who: Who }
  | { readonly op: 'bell'; readonly who: Who; readonly herald: number };

/**
 * What a read does when the value exists and has yet to arrive at the fold's speed.
 * 'blind': the reader sees an empty field and starts fresh.
 * 'refuse': the host raises FoldViolation.
 */
export type LateRead = 'blind' | 'refuse';

export interface HostOptions {
  /** Speed of the fold in cells per tick. Infinity is instant; 1 restricts the host to light speed. */
  readonly foldSpeed?: number;
  /** Bits the host spends on an angle that crosses the fold. Infinity stores a full 64-bit float. */
  readonly precisionBits?: number;
  /** Behaviour of a read that arrives before the write it needs. */
  readonly lateRead?: LateRead;
  /** Seed for a fresh generator. Ignored when rng is given. */
  readonly seed?: number;
  /** Generator shared with other hosts, for reproducible multi-part runs. */
  readonly rng?: Rng;
}

export class FoldViolation extends Error {
  constructor ( readonly key: string ) {
    super ( `read of '${key}' reaches the host before its write can arrive` );
    this.name = 'FoldViolation';
  }
}

interface Cell {
  readonly value: unknown;
  readonly bits: number;
  readonly at: Event;
}

export const hex = ( addr: number ): string => '0x' + addr.toString ( 16 ).toUpperCase ();

const FIRST_ADDR = 0x1040;
const LAST_ADDR = 0x7ff0;
const ADDR_STEP = 16;
const SLOTS = ( LAST_ADDR - FIRST_ADDR ) / ADDR_STEP + 1;

/** The heap slot an address names. An address the host never hands out names none. */
const slotOf = ( addr: number ): number => ( addr - FIRST_ADDR ) / ADDR_STEP;

/** Bits the host spends on a pointer stored in the heap: addresses fit in 16. */
export const POINTER_BITS = 16;

export class Host {
  readonly foldSpeed: number;
  readonly precisionBits: number;
  readonly lateRead: LateRead;
  readonly rng: Rng;

  /** Reads whose writer lies in the reader's past light cone. */
  localReads = 0;
  /** Reads carried through host memory across a spacelike interval. */
  foldReads = 0;
  /** Bits carried by fold reads. */
  foldBits = 0;
  /** History of the current pair, when tracing. */
  trace: TraceEntry[] | null = null;

  /** One slot for each address, empty while the address is free. */
  private readonly heap = new Array<Map<string, Cell> | undefined> ( SLOTS );
  private used = 0;
  private next = 0;

  constructor ( options: HostOptions = {} ) {
    this.foldSpeed = options.foldSpeed ?? Infinity;
    this.precisionBits = options.precisionBits ?? Infinity;
    this.lateRead = options.lateRead ?? 'blind';
    this.rng = options.rng ?? mulberry32 ( options.seed ?? freshSeed () );
  }

  /** Allocate an empty object at the next free address and return the address. */
  alloc (): number {
    for ( let tried = 0; tried < SLOTS; tried++ ) {
      const slot = this.next;
      this.next = ( slot + 1 ) % SLOTS;
      if ( this.heap[slot] ) continue;
      this.heap[slot] = new Map ();
      this.used++;
      return FIRST_ADDR + slot * ADDR_STEP;
    }
    throw new Error ( `heap full: ${SLOTS} live objects` );
  }

  free ( addr: number ): void {
    const slot = slotOf ( addr );
    if ( !this.heap[slot] ) return;
    this.heap[slot] = undefined;
    this.used--;
  }

  /** Number of live objects on the heap. */
  get live (): number {
    return this.used;
  }

  write ( addr: number, key: string, value: unknown, bits: number, at: Event, who: Who ): void {
    this.object ( addr ).set ( key, { value, bits, at } );
    this.trace?.push ( { op: 'write', who, addr, key, value, bits } );
  }

  /**
   * True when a value for `key` has been written, wherever its writer sits. This is the host's own
   * bookkeeping, outside the audit: it counts nothing and never refuses. It may decide whether the
   * host writes or probes a field, never what a measurement returns.
   */
  has ( addr: number, key: string ): boolean {
    return this.object ( addr ).has ( key );
  }

  /** True when a value for `key` exists and has reached `at`, at light speed or at the fold's speed. */
  sees ( addr: number, key: string, at: Event ): boolean {
    const cell = this.object ( addr ).get ( key );
    if ( !cell ) return false;
    if ( this.arrived ( cell, at ) ) return true;
    if ( this.lateRead === 'refuse' ) throw new FoldViolation ( key );
    return false;
  }

  /** Read a value, auditing the read against the light cone. */
  read<T> ( addr: number, key: string, at: Event, who: Who ): T {
    const cell = this.object ( addr ).get ( key );
    if ( !cell ) throw new Error ( `no value for '${key}' at ${hex ( addr )}` );
    if ( !this.arrived ( cell, at ) ) throw new FoldViolation ( key );
    const fold = !inPastLightCone ( cell.at, at );
    if ( fold ) {
      this.foldReads++;
      this.foldBits += cell.bits;
    } else {
      this.localReads++;
    }
    this.trace?.push ( { op: 'read', who, addr, key, value: cell.value, bits: cell.bits, fold } );
    return cell.value as T;
  }

  /** Record a trace entry when tracing. */
  note ( entry: TraceEntry ): void {
    this.trace?.push ( entry );
  }

  /** Round an angle to the host's precision. */
  quantize ( theta: number ): number {
    if ( this.precisionBits === Infinity ) return theta;
    const steps = 2 ** this.precisionBits;
    return ( Math.round ( ( theta / TAU ) * steps ) / steps ) * TAU;
  }

  /** Bits the host spends on one angle. */
  get angleBits (): number {
    return this.precisionBits === Infinity ? 64 : this.precisionBits;
  }

  /** A value written inside the reader's past light cone is always there; a fold slower than light only limits the rest. */
  private arrived ( cell: Cell, at: Event ): boolean {
    return inPastLightCone ( cell.at, at ) || reaches ( cell.at, at, this.foldSpeed );
  }

  private object ( addr: number ): Map<string, Cell> {
    const obj = this.heap[slotOf ( addr )];
    if ( !obj ) throw new Error ( `dangling pointer ${hex ( addr )}` );
    return obj;
  }
}