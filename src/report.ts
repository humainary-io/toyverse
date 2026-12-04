/**
 * The full report: the booklet's experiments over its hosts, as text lines.
 *
 * A generator, so a terminal prints each row as it is computed and a browser can
 * yield to the page between rows.
 */

import { BACKENDS, BACKEND_IDS, type BackendId, decohering, lopsided, selectiveLoss } from './backends.js';
import {
  GARG_MERMIN_EFFICIENCY,
  bell,
  dephasedWinRate,
  honestLossWinRate,
  icCrossing,
  icReach,
  informationCausality,
  informationCausalityByTarget,
  play,
} from './experiments.js';
import { SWAP_ARRIVAL, swap } from './swap.js';
import { mulberry32 } from './rng.js';
import { C, D } from './spacetime.js';

export interface ReportOptions {
  /** Fewer pairs and runs: under a second in place of a few seconds. */
  readonly quick?: boolean;
  /** Seed for the whole report. Default 1. */
  readonly seed?: number;
  /** Clock in milliseconds, for the closing timing line. */
  readonly now?: () => number;
}

const f = ( v: number, digits: number, width: number ): string => v.toFixed ( digits ).padStart ( width );
const l = ( s: string, width: number ): string => s.padEnd ( width );
const r = ( s: string, width: number ): string => s.padStart ( width );

export function* report ( options: ReportOptions = {} ): Generator<string, void, void> {
  const seed = options.seed ?? 1;
  const rng = mulberry32 ( seed );
  const now = options.now ?? ( () => ( typeof performance !== 'undefined' ? performance.now () : Date.now () ) );
  const start = now ();
  const pairs = options.quick ? 8000 : 100_000;
  const strictPairs = options.quick ? 2000 : 10_000;
  const runs = options.quick ? 4000 : 50_000;
  const depths = [1, 2, 3, 4, 5];

  yield 'TOY: a 1-D world on a host machine';
  yield `  source at x=0, detectors at x=-${D} and x=+${D}, c = ${C} cell/tick, seed ${seed}`;
  yield '';

  yield `1. BELL TEST, spacelike separation (CHSH game, ${pairs} pairs per backend)`;
  yield '   local bound: win 0.750 (S=2)   quantum: 0.854 (S=2.83)   PR: 1.000 (S=4)';
  const noise = 5 * Math.sqrt ( 2 / pairs );
  yield `   'signals' flags a shift in Bob's local statistics above ${noise.toFixed ( 3 )}`;
  yield '';
  yield `   ${l ( 'backend', 8 )}${l ( 'how', 31 )}${r ( 'win', 7 )}${r ( 'S', 7 )}${r ( 'signal', 9 )}${r ( '', 2 )}${r ( 'fold bits/pair', 15 )}`;
  for ( const id of BACKEND_IDS ) {
    const be = BACKENDS[id];
    const s = bell ( be, { pairs, rng } );
    const flag = s.drift > noise ? 'signals' : '';
    yield `   ${l ( be.id, 8 )}${l ( be.summary, 31 )}${f ( s.win, 3, 7 )}${f ( s.bellScore, 2, 7 )}${f ( s.drift, 3, 9 )}  ${f ( s.foldBitsPerPair, 1, 8 )}  ${flag}`.trimEnd ();
  }
  yield '';

  yield `2. STRICT HOST: fold reads forbidden (${strictPairs} pairs per run)`;
  yield `   ${l ( 'backend', 8 )}${r ( 'spacelike', 14 )}${r ( 'timelike', 14 )}`;
  const timelike = 2 * D + 1; // Bob measures after light from Alice has arrived
  for ( const id of BACKEND_IDS ) {
    const cells = [0, timelike].map ( ( delay ) => {
      const s = bell ( id, { pairs: strictPairs, rng, delay, foldSpeed: C, lateRead: 'refuse' } );
      return s.blocked ? 'blocked' : `win ${s.win.toFixed ( 3 )}`;
    } );
    yield `   ${l ( id, 8 )}${r ( cells[0], 14 )}${r ( cells[1], 14 )}`;
  }
  yield '';

  const icIds: BackendId[] = ['copy', 'alias', 'pr75', 'pr'];
  yield `3. INFORMATION CAUSALITY (${runs} runs per depth)`;
  yield '   Alice holds 2^n bits and sends ONE bit. Bob picks a target bit.';
  yield '   IC sum = 2^n x (1 - h(success)). Physical theories keep it <= 1.';
  yield '';
  yield '   ' + r ( 'n', 3 ) + r ( 'bits', 6 ) + icIds.map ( ( id ) => r ( id, 18 ) ).join ( '' );
  yield '   ' + ' '.repeat ( 9 ) + icIds.map ( () => r ( 'measured (pred)', 18 ) ).join ( '' );
  for ( const n of depths ) {
    let row = `   ${r ( String ( n ), 3 )}${r ( String ( 2 ** n ), 6 )}`;
    for ( const id of icIds ) {
      const m = informationCausality ( id, n, { runs, rng } );
      row += `${f ( m.reach, 2, 9 )}${m.reach > 1 ? '!' : ' '}(${f ( icReach ( BACKENDS[id].bias, n ), 2, 6 )})`;
    }
    yield row;
  }
  yield '   ! marks an IC sum above 1: Bob reaches more than the one bit sent';
  yield '';
  yield '   Extrapolated IC sum at depth n for correlation bias E (CHSH S = 4E):';
  const biases = [0.5, Math.SQRT1_2, 0.75, 1];
  yield '   ' + r ( 'n', 3 ) + ['E=0.50', 'E=0.707', 'E=0.75', 'E=1.00'].map ( ( s ) => r ( s, 12 ) ).join ( '' );
  for ( const n of [1, 2, 4, 6, 8, 10, 12] ) {
    yield '   ' + r ( String ( n ), 3 ) + biases.map ( ( e ) => f ( icReach ( e, n ), 2, 12 ) ).join ( '' );
  }
  yield '   Large n: sum ~ (2E^2)^n / (2 ln 2). It stays bounded iff E <= 1/sqrt(2),';
  yield "   which is Tsirelson's bound, S <= 2*sqrt(2).";
  yield '';

  const rounds = options.quick ? 8000 : 100_000;
  yield `4. ENTANGLEMENT SWAPPING (two pairs, station at x=0, ${rounds} rounds per row)`;
  const endsTick = SWAP_ARRIVAL + 1; // swap's default for Alice and Bob
  const lastTick = endsTick + D; // light from both ends has reached the station
  yield `   Alice and Bob measure at tick ${endsTick}. Sorted: each round read through its herald.`;
  yield `   ${l ( 'station', 16 )}${l ( 'host reads', 18 )}${r ( 'raw', 7 )}${r ( 'sorted', 9 )}${r ( 'fold bits/round', 18 )}`;
  for ( const [tick, label] of [[SWAP_ARRIVAL, `first (tick ${SWAP_ARRIVAL})`], [lastTick, `last (tick ${lastTick})`]] as const ) {
    for ( const [speed, reads] of [[Infinity, 'through the fold'], [C, 'light speed only']] as const ) {
      const s = swap ( { rounds, rng, stationTick: tick, foldSpeed: speed } );
      yield `   ${l ( label, 16 )}${l ( reads, 18 )}${f ( s.rawWin, 3, 7 )}${f ( s.win, 3, 9 )}${f ( s.foldBitsPerRound, 1, 18 )}`;
    }
  }
  yield '';

  yield `5. DECOHERENCE AND LOSS (${pairs} pairs per row)`;
  yield `   ${l ( 'environment coupling', 24 )}${r ( 'win', 7 )}${r ( 'predicted', 11 )}`;
  for ( const p of [0, 0.25, 0.5, 1] ) {
    yield `   ${l ( p.toFixed ( 2 ), 24 )}${f ( play ( decohering ( p ), { pairs, rng } ).winRate, 3, 7 )}${f ( dephasedWinRate ( p ), 3, 11 )}`;
  }
  yield '';
  yield `   ${l ( 'alias, detector efficiency', 28 )}${r ( 'every round', 13 )}${r ( 'predicted', 11 )}${r ( 'coincidences', 14 )}`;
  for ( const e of [0.75, 0.8, 0.85, 0.9, 1] ) {
    const t = play ( 'alias', { pairs, rng, efficiency: e } );
    yield `   ${l ( e.toFixed ( 2 ), 28 )}${f ( t.winRate, 3, 13 )}${f ( honestLossWinRate ( e ), 3, 11 )}${f ( t.coincidenceWinRate, 3, 14 )}`;
  }
  const lossy = play ( selectiveLoss (), { pairs, rng } );
  yield `   every round beats 0.750 above efficiency ${GARG_MERMIN_EFFICIENCY.toFixed ( 3 )} (Garg and Mermin)`;
  yield `   selective-loss host: coincidences ${lossy.coincidenceWinRate.toFixed ( 3 )}, every round ${lossy.winRate.toFixed ( 3 )}, detection ${lossy.detectionRate.toFixed ( 3 )}, fold bits ${lossy.foldBitsPerPair.toFixed ( 1 )}`;
  yield '';

  const lop = lopsided ();
  yield `6. BELOW THE CEILING (${pairs} pairs, ${runs} protocol runs)`;
  yield '   Fair outputs that agree on three setting pairs and 75% of the time on the fourth.';
  yield '   No quantum state allows it: perfect agreement on three pairs forces the fourth.';
  yield '';
  yield `   ${l ( 'backend', 10 )}${l ( 'how', 29 )}${r ( 'win', 7 )}${r ( 'S', 7 )}${r ( 'signal', 9 )}${r ( '', 2 )}${r ( 'fold bits/pair', 15 )}`;
  const ls = bell ( lop, { pairs, rng } );
  const lflag = ls.drift > noise ? 'signals' : '';
  yield `   ${l ( lop.id, 10 )}${l ( lop.summary, 29 )}${f ( ls.win, 3, 7 )}${f ( ls.bellScore, 2, 7 )}${f ( ls.drift, 3, 9 )}  ${f ( ls.foldBitsPerPair, 1, 8 )}  ${lflag}`.trimEnd ();
  yield '';
  const byBit = informationCausalityByTarget ( lop, 1, { runs, rng } );
  const [first, second] = byBit.success;
  yield '   Information causality at depth 1, scored bit by bit: Alice holds 2 bits and sends 1.';
  yield `   Bob asks for bit 1: success ${first.toFixed ( 3 )}   Bob asks for bit 2: success ${second.toFixed ( 3 )}`;
  yield `   IC sum = (1 - h(${first.toFixed ( 3 )})) + (1 - h(${second.toFixed ( 3 )})) = ${byBit.reach.toFixed ( 2 )}${byBit.reach > 1 ? '!' : ''}`;
  const even = icReach ( lop.bias, 1 );
  const crossing = icCrossing ( lop.bias );
  yield `   An even box with the same S sums to ${even.toFixed ( 2 )} at depth 1 and ${crossing === null ? 'never passes 1' : `passes 1 at depth ${crossing}`}.`;
  yield '';
  yield `done in ${( ( now () - start ) / 1000 ).toFixed ( 1 )}s`;
}