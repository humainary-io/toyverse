/**
 * Randomness for the toy universe.
 *
 * Every random draw in Toy goes through an Rng, so a seed reproduces a run exactly,
 * in Node and in the browser alike.
 */

/** A source of uniform random numbers in [0, 1). */
export type Rng = () => number;

/** A classical bit. */
export type Bit = 0 | 1;

/**
 * Mulberry32: a small, fast, seedable generator with a period of 2^32.
 * Suited to simulation; unsuited to cryptography.
 */
export function mulberry32 ( seed: number ): Rng {
  let a = seed >>> 0;
  return () => {
    a = ( a + 0x6d2b79f5 ) >>> 0;
    let t = a;
    t = Math.imul ( t ^ ( t >>> 15 ), t | 1 );
    t ^= t + Math.imul ( t ^ ( t >>> 7 ), t | 61 );
    return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;
  };
}

/** A fresh 32-bit seed drawn from the platform's generator. */
export function freshSeed (): number {
  return Math.floor ( Math.random () * 0x100000000 ) >>> 0;
}

/** A fair coin. */
export const coin = ( rng: Rng ): Bit => ( rng () < 0.5 ? 0 : 1 );

/** The other bit. */
export const flip = ( b: Bit ): Bit => ( b === 0 ? 1 : 0 );

/** Exclusive or: 1 when the two bits differ. */
export const xor = ( a: Bit, b: Bit ): Bit => ( a === b ? 0 : 1 );