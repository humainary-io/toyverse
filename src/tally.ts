/**
 * Tally: the scores of many pairs.
 */

import type { Bit } from './rng.js';
import type { PairResult } from './world.js';

/** counts[x][y] = [rounds, rounds where one side answered 1]. */
type Counts = [number, number][][];

const noCounts = (): Counts => [
  [[0, 0], [0, 0]],
  [[0, 0], [0, 0]],
];

/** The largest of the shifts that could be measured. NaN when none could. */
function largest ( shifts: readonly number[] ): number {
  let m = NaN;
  for ( const shift of shifts ) if ( !Number.isNaN ( shift ) ) m = Number.isNaN ( m ) ? shift : Math.max ( m, shift );
  return m;
}

export class Tally {
  /** Pairs counted. */
  n = 0;
  /** Rounds won. */
  wins = 0;
  /** Bits read through the fold, over all pairs. */
  foldBits = 0;
  /** Rounds in which both detectors clicked. */
  coincidences = 0;
  /** Coincidence rounds won. */
  coincidenceWins = 0;
  private readonly alice = noCounts ();
  private readonly bob = noCounts ();

  add ( r: PairResult ): this {
    this.n++;
    if ( r.win ) this.wins++;
    this.foldBits += r.foldBits;
    if ( r.coincidence ) {
      this.coincidences++;
      if ( r.win ) this.coincidenceWins++;
    }
    const alice = this.alice[r.x][r.y];
    alice[0]++;
    alice[1] += r.a;
    const bob = this.bob[r.x][r.y];
    bob[0]++;
    bob[1] += r.b;
    return this;
  }

  /** Fraction of CHSH rounds won. */
  get winRate (): number {
    return this.n ? this.wins / this.n : NaN;
  }

  /**
   * Bell score S = 8p - 4: 2 for a shared plan, 2√2 for quantum pairs, 4 for a perfect box.
   * It equals the CHSH sum when the four question pairs come up equally often.
   */
  get bellScore (): number {
    return 8 * this.winRate - 4;
  }

  /** Win rate over coincidences only: the fair-sampling convention. */
  get coincidenceWinRate (): number {
    return this.coincidences ? this.coincidenceWins / this.coincidences : NaN;
  }

  /** Fraction of rounds in which both detectors clicked. */
  get detectionRate (): number {
    return this.n ? this.coincidences / this.n : NaN;
  }

  get foldBitsPerPair (): number {
    return this.n ? this.foldBits / this.n : 0;
  }

  /** How often Alice answers 1, given both questions. */
  aliceRate ( x: Bit, y: Bit ): number {
    const [rounds, ones] = this.alice[x][y];
    return rounds ? ones / rounds : NaN;
  }

  /** How often Bob answers 1, given both questions. */
  bobRate ( x: Bit, y: Bit ): number {
    const [rounds, ones] = this.bob[x][y];
    return rounds ? ones / rounds : NaN;
  }

  /**
   * The largest shift in Bob's own statistics produced by Alice's question, over the questions
   * of Bob's that met both of Alice's. NaN when none did.
   */
  get drift (): number {
    return largest ( ( [0, 1] as const ).map ( ( y ) => Math.abs ( this.bobRate ( 0, y ) - this.bobRate ( 1, y ) ) ) );
  }

  /** The same shift the other way: in Alice's statistics, produced by Bob's question. It shows when Bob measures first. */
  get aliceDrift (): number {
    return largest ( ( [0, 1] as const ).map ( ( x ) => Math.abs ( this.aliceRate ( x, 0 ) - this.aliceRate ( x, 1 ) ) ) );
  }

  /** Five standard errors of a drift for a sealed channel, when the four question pairs come up equally often. */
  get noise (): number {
    return 5 * Math.sqrt ( 2 / Math.max ( this.n, 1 ) );
  }

  /** One side's statistics move with the other side's question: a message channel is open. False when neither drift can be measured. */
  get signals (): boolean {
    return this.drift > this.noise || this.aliceDrift > this.noise;
  }
}