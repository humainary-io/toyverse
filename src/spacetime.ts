/**
 * The simulated world's geometry: one dimension of space, integer ticks of time,
 * and a speed of light of one cell per tick.
 */

/** Speed of light, in cells per tick. */
export const C = 1;

/** Distance from the source to each detector, in cells. */
export const D = 10;

/** A full turn, in radians. */
export const TAU = 2 * Math.PI;

const EPS = 1e-9;

/** A point in spacetime: tick t, cell x. */
export interface Event {
  readonly t: number;
  readonly x: number;
}

export const at = ( t: number, x: number ): Event => ( { t, x } );

/** How two events relate under the light cone. */
export type Interval = 'timelike' | 'lightlike' | 'spacelike';

export function interval ( a: Event, b: Event ): Interval {
  const dt = Math.abs ( b.t - a.t );
  const dx = Math.abs ( b.x - a.x );
  if ( Math.abs ( dx - C * dt ) <= EPS ) return 'lightlike';
  return dx < C * dt ? 'timelike' : 'spacelike';
}

/** True when a light-speed message sent at `writer` can reach `reader`. */
export function inPastLightCone ( writer: Event, reader: Event ): boolean {
  return reaches ( writer, reader, C );
}

/**
 * True when a message travelling at `speed` cells per tick, sent at `writer`, can reach `reader`.
 * Infinity models an instant fold: any reader at the same tick or later.
 */
export function reaches ( writer: Event, reader: Event, speed: number ): boolean {
  const dt = reader.t - writer.t;
  if ( dt < 0 ) return false;
  return speed === Infinity || Math.abs ( reader.x - writer.x ) <= speed * dt + EPS;
}