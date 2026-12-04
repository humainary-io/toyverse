import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  type Backend,
  BACKENDS,
  BACKEND_IDS,
  D,
  FoldViolation,
  Host,
  Tally,
  at,
  bell,
  correlationCurve,
  icCrossing,
  icPredicted,
  icReach,
  icTrial,
  informationCausality,
  informationCausalityByTarget,
  interval,
  latencySweep,
  play,
  report,
  runPair,
  SOURCE,
  timeline,
  swap,
  swapRound,
  decohering,
  decoherenceSweep,
  dephasedWinRate,
  selectiveLoss,
  honestLossWinRate,
  lossSweep,
  lopsided,
  prBox,
  foldArrival,
  stateVectorLog10Bytes,
} from '../src/index.js';

const QUANTUM = ( 1 + Math.SQRT1_2 ) / 2;
const near = ( actual: number, expected: number, tol: number, what: string ) =>
  assert.ok ( Math.abs ( actual - expected ) <= tol, `${what}: ${actual.toFixed ( 4 )} differs from ${expected.toFixed ( 4 )} by more than ${tol}` );

test ( 'spacetime intervals', () => {
  assert.equal ( interval ( at ( D, -D ), at ( D, D ) ), 'spacelike' );
  assert.equal ( interval ( at ( D, -D ), at ( 3 * D, D ) ), 'lightlike' );
  assert.equal ( interval ( at ( D, -D ), at ( 3 * D + 1, D ) ), 'timelike' );
} );

test ( 'a seed reproduces a run exactly', () => {
  for ( const id of BACKEND_IDS ) {
    const a = play ( id, { pairs: 3000, seed: 42 } );
    const b = play ( id, { pairs: 3000, seed: 42 } );
    assert.equal ( a.wins, b.wins, id );
    assert.equal ( a.foldBits, b.foldBits, id );
  }
} );

test ( 'win rates match the three ceilings', () => {
  const expected: Record<string, number> = { copy: 0.75, alias: QUANTUM, onebit: QUANTUM, leaky: QUANTUM, pr75: 0.875, pr: 1 };
  for ( const id of BACKEND_IDS ) near ( play ( id, { pairs: 60_000, seed: 7 } ).winRate, expected[id], 0.008, id );
} );

test ( 'fold traffic per pair', () => {
  const expected: Record<string, number> = { copy: 0, alias: 65, onebit: 1, leaky: 65, pr75: 1, pr: 1 };
  for ( const id of BACKEND_IDS ) assert.equal ( play ( id, { pairs: 2000, seed: 3 } ).foldBitsPerPair, expected[id], id );
} );

test ( 'only the leaky host signals', () => {
  for ( const id of BACKEND_IDS ) {
    const t = play ( id, { pairs: 60_000, seed: 11 } );
    assert.equal ( t.signals, id === 'leaky', `${id} drift ${t.drift.toFixed ( 4 )}` );
  }
  near ( play ( 'leaky', { pairs: 60_000, seed: 11 } ).drift, 0.354, 0.02, 'leaky drift' );
} );

test ( 'a host that refuses late reads blocks spacelike pairs and allows timelike ones', () => {
  for ( const id of BACKEND_IDS ) {
    const s = bell ( id, { pairs: 2000, seed: 5, foldSpeed: 1, lateRead: 'refuse' } );
    assert.equal ( s.blocked, id !== 'copy', id );
  }
  const later = bell ( 'alias', { pairs: 20_000, seed: 5, foldSpeed: 1, lateRead: 'refuse', delay: 2 * D + 1 } );
  assert.equal ( later.blocked, false );
  near ( later.win, QUANTUM, 0.012, 'timelike alias' );
  assert.equal ( later.foldBitsPerPair, 0, 'timelike reads are local' );
} );

test ( 'a light-speed host answers blind at spacelike separation', () => {
  near ( play ( 'alias', { pairs: 20_000, seed: 9, foldSpeed: 1 } ).winRate, 0.5, 0.012, 'alias blind' );
  near ( play ( 'pr', { pairs: 20_000, seed: 9, foldSpeed: 1 } ).winRate, 0.75, 0.012, 'pr blind' );
} );

test ( 'a finite fold restores correlation once its write arrives', () => {
  const sweep = latencySweep ( 'alias', { foldSpeed: 2, pairs: 6000, seed: 13 } );
  near ( sweep[9].win, 0.5, 0.025, 'before arrival' );
  near ( sweep[10].win, QUANTUM, 0.02, 'on arrival' );
} );

test ( 'precision blurs anticorrelation at equal settings', () => {
  const exact = correlationCurve ( 'alias', { pairs: 4000, seed: 17 } );
  const coarse = correlationCurve ( 'alias', { pairs: 4000, seed: 17, precisionBits: 2 } );
  near ( exact[0].same, 0, 0.005, 'exact at 0°' );
  assert.ok ( coarse[0].same > 0.04, `coarse at 0°: ${coarse[0].same}` );
  near ( exact[9].same, 0.5, 0.03, 'exact at 90°' );
  const plan = correlationCurve ( 'copy', { pairs: 4000, seed: 17 } );
  near ( plan[9].same, 0.5, 0.03, 'plan at 90°' );
  near ( plan[4].same, 40 / 180, 0.03, 'plan at 40°' );
} );

test ( 'information causality on the hosts themselves', () => {
  assert.equal ( informationCausality ( 'pr', 3, { runs: 500, seed: 1 } ).reach, 8 );
  for ( const depth of [1, 2, 3] ) {
    const m = informationCausality ( 'alias', depth, { runs: 20_000, seed: depth } );
    assert.ok ( m.reach < 1, `alias depth ${depth}: ${m.reach}` );
    near ( m.success, icPredicted ( Math.SQRT1_2, depth ).success, 0.012, `alias success depth ${depth}` );
  }
  const noisy = informationCausality ( 'pr75', 3, { runs: 40_000, seed: 2 } );
  near ( noisy.success, icPredicted ( 0.75, 3 ).success, 0.01, 'pr75 success at depth 3' );
} );

test ( 'a lopsided host stays below the ceiling and breaks information causality bit by bit', () => {
  const s = bell ( lopsided (), { pairs: 60_000, seed: 71 } );
  near ( s.win, 0.8125, 0.008, 'lopsided win' );
  assert.equal ( s.signals, false, `lopsided drift ${s.drift.toFixed ( 4 )}` );
  assert.equal ( s.foldBitsPerPair, 1 );
  const byBit = informationCausalityByTarget ( lopsided (), 1, { runs: 20_000, seed: 72 } );
  assert.equal ( byBit.success[0], 1 );
  near ( byBit.success[1], 0.625, 0.012, 'second bit' );
  assert.ok ( byBit.reach > 1, `reach bit by bit ${byBit.reach}` );
  const pooled = informationCausality ( lopsided (), 1, { runs: 20_000, seed: 72 } );
  assert.ok ( pooled.reach < 1, `pooled reach ${pooled.reach}` );
} );

test ( 'predicted reach and crossings', () => {
  assert.equal ( icCrossing ( 0.5 ), null );
  assert.equal ( icCrossing ( Math.SQRT1_2 ), null );
  assert.equal ( icCrossing ( 0.75 ), 3 );
  assert.equal ( icCrossing ( 1 ), 1 );
  near ( icReach ( Math.SQRT1_2, 400 ), 1 / ( 2 * Math.LN2 ), 0.01, 'quantum limit' );
  assert.ok ( Number.isFinite ( icReach ( 0.5, 2000 ) ) );
} );

test ( 'a traced pair lays out on a timeline', () => {
  const host = new Host ( { seed: 21 } );
  const r = runPair ( host, BACKENDS.alias, 0, 1, { trace: true } );
  const tl = timeline ( r );
  assert.ok ( r.trace && r.trace.length > 0 );
  assert.ok ( tl.end > Math.max ( tl.alice, tl.bob ) );
  assert.equal ( r.foldBits, 65 );
  assert.equal ( host.live, 0, 'the pair frees its object' );
  for ( let i = 1; i < tl.entries.length; i++ ) assert.ok ( tl.entries[i].at >= tl.entries[i - 1].at );
} );

test ( 'tally adds up', () => {
  const t = new Tally ();
  const host = new Host ( { seed: 4 } );
  for ( let i = 0; i < 100; i++ ) t.add ( runPair ( host, 'pr', 1, 1 ) );
  assert.equal ( t.winRate, 1 );
  assert.equal ( t.bellScore, 4 );
} );

test ( 'the quick report runs end to end', () => {
  const lines = [...report ( { quick: true, seed: 1 } )];
  assert.ok ( lines[0].startsWith ( 'TOY' ) );
  assert.ok ( lines.some ( ( line ) => line.includes ( 'signals' ) ) );
  assert.ok ( lines.some ( ( line ) => line.includes ( 'blocked' ) ) );
  assert.ok ( lines.at ( -1 )?.startsWith ( 'done in' ) );
} );

test ( 'swapping: sorted rounds are entangled, unsorted rounds are coins', () => {
  const first = swap ( { rounds: 40_000, seed: 31, stationTick: 5 } );
  near ( first.win, QUANTUM, 0.01, 'sorted, station first' );
  near ( first.rawWin, 0.5, 0.012, 'unsorted, station first' );
  assert.ok ( first.foldBitsPerRound > 0, 'station first reads across the fold' );
  for ( const h of first.byHerald ) near ( h.share, 0.25, 0.01, `share of ${h.state}` );
} );

test ( 'delayed-choice swapping keeps every read inside the light cone', () => {
  const late = swap ( { rounds: 40_000, seed: 32, stationTick: 16 } );
  near ( late.win, QUANTUM, 0.01, 'sorted, station last' );
  assert.equal ( late.foldBitsPerRound, 0 );
  const lightLate = swap ( { rounds: 40_000, seed: 33, stationTick: 16, foldSpeed: 1 } );
  near ( lightLate.win, QUANTUM, 0.01, 'light-speed host, station last' );
  const lightFirst = swap ( { rounds: 40_000, seed: 34, stationTick: 5, foldSpeed: 1 } );
  near ( lightFirst.win, 0.5, 0.012, 'light-speed host, station first' );
} );

test ( 'decoherence follows the predicted curve', () => {
  for ( const p of [0, 0.5, 1] ) near ( play ( decohering ( p ), { pairs: 60_000, seed: 41 } ).winRate, dephasedWinRate ( p ), 0.01, `coupling ${p}` );
  near ( dephasedWinRate ( 1 ), 0.5 + Math.SQRT2 / 8, 1e-12, 'fully dephased' );
} );

test ( 'honest loss: coincidences stay quantum, every round crosses 75% near 82.8%', () => {
  const low = play ( 'alias', { pairs: 60_000, seed: 51, efficiency: 0.8 } );
  const high = play ( 'alias', { pairs: 60_000, seed: 52, efficiency: 0.9 } );
  near ( low.coincidenceWinRate, QUANTUM, 0.012, 'coincidences at 0.8' );
  near ( low.winRate, honestLossWinRate ( 0.8 ), 0.01, 'every round at 0.8' );
  assert.ok ( low.winRate < 0.75 && high.winRate > 0.75 );
} );

test ( 'selective loss fakes the singlet in coincidences with no fold', () => {
  const t = play ( selectiveLoss (), { pairs: 100_000, seed: 61 } );
  near ( t.coincidenceWinRate, QUANTUM, 0.01, 'coincidences' );
  near ( t.detectionRate, 0.5, 0.01, 'detection' );
  assert.equal ( t.foldBitsPerPair, 0 );
  assert.ok ( t.winRate < 0.75, `every round ${t.winRate}` );
} );

test ( 'alloc never hands out a live address and refuses when the heap is full', () => {
  const host = new Host ( { seed: 1 } );
  const addrs = new Set<number> ();
  for ( let i = 0; i < 1788; i++ ) addrs.add ( BACKENDS.pr.createPair ( host, SOURCE )[0].addr ?? -1 );
  assert.equal ( addrs.size, 1788 );
  assert.throws ( () => BACKENDS.pr.createPair ( host, SOURCE ), /heap full/ );
} );

test ( 'a fold slower than light still lets local reads through', () => {
  const s = bell ( 'pr', { pairs: 20_000, seed: 81, foldSpeed: 0.5 } );
  assert.equal ( s.blocked, false );
  near ( s.win, 0.75, 0.012, 'pr behind a slow fold' );
} );

test ( 'the curve counts coincidences, so selective loss traces the singlet', () => {
  const c = correlationCurve ( selectiveLoss (), { pairs: 20_000, seed: 82, stepDeg: 45 } );
  near ( c[1].same, Math.sin ( Math.PI / 8 ) ** 2, 0.015, '45°' );
  near ( c[3].same, Math.sin ( ( 3 * Math.PI ) / 8 ) ** 2, 0.015, '135°' );
} );

test ( 'timeline puts a lost side at its own time', () => {
  let checked = 0;
  for ( let seed = 1; seed <= 40; seed++ ) {
    const tl = timeline ( runPair ( new Host ( { seed } ), 'alias', 0, 0, { trace: true, efficiency: 0.5 } ) );
    for ( const e of tl.entries ) {
      if ( e.entry.op !== 'lost' ) continue;
      assert.equal ( e.at, e.entry.who === 'Alice' ? tl.alice : tl.bob );
      checked++;
    }
  }
  assert.ok ( checked > 0 );
} );

test ( 'a pair that fails to form leaks nothing', () => {
  const host = new Host ( { seed: 83, foldSpeed: 1, lateRead: 'refuse' } );
  assert.throws ( () => runPair ( host, decohering ( 1 ), 0, 0, { trace: true } ) );
  assert.equal ( host.live, 0 );
  assert.equal ( host.trace, null );
} );

test ( 'drift skips questions Alice never met', () => {
  const host = new Host ( { seed: 84 } );
  const t = new Tally ();
  for ( const [x, y] of [[0, 0], [1, 0], [0, 1]] as const ) t.add ( runPair ( host, 'leaky', x, y ) );
  assert.ok ( !Number.isNaN ( t.drift ), 'one empty cell' );
  assert.ok ( Number.isNaN ( new Tally ().drift ), 'no rounds' );
} );

test ( 'a swap round that fails leaks nothing', () => {
  const strict = new Host ( { seed: 85, foldSpeed: 1, lateRead: 'refuse' } );
  assert.throws ( () => swapRound ( strict, 0, 0, { trace: true } ), FoldViolation );
  assert.equal ( strict.live, 0 );
  assert.equal ( strict.trace, null );
  const crowded = new Host ( { seed: 85 } );
  for ( let i = 0; i < 1787; i++ ) BACKENDS.pr.createPair ( crowded, SOURCE );
  assert.throws ( () => swapRound ( crowded, 0, 0 ), /heap full/ );
  assert.equal ( crowded.live, 1787, 'the one object the round got is freed' );
} );

test ( 'an information-causality run that fails leaks nothing', () => {
  const host = new Host ( { seed: 86, foldSpeed: 1, lateRead: 'refuse' } );
  assert.throws ( () => icTrial ( host, 'alias', 3 ), FoldViolation );
  assert.equal ( host.live, 0 );
} );

test ( 'a pair with one object for each particle frees both', () => {
  const twin: Backend = {
    ...BACKENDS.copy,
    id: 'twin',
    createPair ( host ) {
      return [{ side: 0, addr: host.alloc (), lambda: 0 }, { side: 1, addr: host.alloc (), lambda: 0 }];
    },
  };
  const host = new Host ( { seed: 87 } );
  runPair ( host, twin, 0, 0 );
  assert.equal ( host.live, 0, 'runPair' );
  icTrial ( host, twin, 3 );
  assert.equal ( host.live, 0, 'icTrial' );
} );

test ( 'on a light-speed host each side keeps its own environment record', () => {
  for ( let seed = 1; seed <= 20; seed++ ) {
    const r = runPair ( new Host ( { seed, foldSpeed: 1 } ), decohering ( 1 ), 0, 0, { trace: true } );
    const own = r.trace?.some ( ( e ) => e.op === 'read' && e.who === 'Alice' && e.key === 'dir0' && !e.fold );
    assert.ok ( own, `seed ${seed}: Alice reads the direction the environment left on her particle` );
  }
  // The two meetings are spacelike, so no host without a fold can relate them, however late Bob measures.
  near ( play ( decohering ( 1 ), { pairs: 40_000, seed: 88, foldSpeed: 1, delay: 2 * D + 1 } ).winRate, 0.5, 0.012, 'both particles dephased apart' );
} );

test ( 'a strict host lets the station act between the two ends, whichever measures first', () => {
  for ( const [aliceTick, bobTick] of [[6, 26], [26, 6]] ) {
    const s = swap ( { rounds: 20_000, seed: 89, foldSpeed: 1, lateRead: 'refuse', aliceTick, stationTick: 10, bobTick } );
    near ( s.win, QUANTUM, 0.012, `Alice at ${aliceTick}, Bob at ${bobTick}` );
    assert.equal ( s.foldBitsPerRound, 0 );
  }
} );

test ( 'signalling is caught in either direction', () => {
  const t = play ( 'leaky', { pairs: 20_000, seed: 90, delay: -1 } );
  assert.equal ( t.drift, 0, 'Bob measures first, so his statistics stay put' );
  near ( t.aliceDrift, Math.SQRT1_2, 0.03, 'Alice drift' );
  assert.equal ( t.signals, true );
  assert.equal ( bell ( 'leaky', { pairs: 20_000, seed: 90, delay: -1 } ).signals, true );
  const sealed = play ( 'alias', { pairs: 20_000, seed: 90, delay: -1 } );
  assert.equal ( sealed.signals, false, `alias drifts ${sealed.drift.toFixed ( 4 )} and ${sealed.aliceDrift.toFixed ( 4 )}` );
} );

test ( 'out-of-range inputs are clamped or refused', () => {
  assert.equal ( prBox ( 3 ).bias, 1 );
  assert.equal ( prBox ( -3 ).bias, -1 );
  assert.equal ( play ( prBox ( -3 ), { pairs: 500, seed: 91 } ).winRate, 0 );
  assert.equal ( icReach ( -0.75, 3 ), icReach ( 0.75, 3 ) );
  assert.equal ( icReach ( -0.5, 40 ), icReach ( 0.5, 40 ) );
  assert.throws ( () => correlationCurve ( 'alias', { stepDeg: 0 } ), RangeError );
} );

test ( 'the command line refuses a seed the generator would cut short', () => {
  const cli = fileURLToPath ( new URL ( '../src/cli.js', import.meta.url ) );
  const run = ( ...args: string[] ) => spawnSync ( process.execPath, [cli, ...args], { encoding: 'utf8' } );
  const tooLarge = run ( '--seed', '4294967296' );
  assert.equal ( tooLarge.status, 2 );
  assert.match ( tooLarge.stderr, /--seed takes an integer from 0 to 4294967295/ );
  assert.equal ( run ( '--seed=-1' ).status, 2 );
  assert.equal ( run ( '--bogus' ).status, 2 );
  const largest = run ( '--quick', '--seed=4294967295' );
  assert.equal ( largest.status, 0 );
  assert.match ( largest.stdout, /seed 4294967295/ );
} );

test ( 'the sweeps follow their predictions', () => {
  for ( const { coupling, win } of decoherenceSweep ( { couplings: [0, 0.5, 1], pairs: 40_000, seed: 92 } ) ) {
    near ( win, dephasedWinRate ( coupling ), 0.012, `coupling ${coupling}` );
  }
  for ( const row of lossSweep ( 'alias', { efficiencies: [0.7, 1], pairs: 40_000, seed: 93 } ) ) {
    near ( row.win, honestLossWinRate ( row.efficiency ), 0.012, `every round at ${row.efficiency}` );
    near ( row.coincidenceWin, QUANTUM, 0.012, `coincidences at ${row.efficiency}` );
    near ( row.detection, row.efficiency ** 2, 0.012, `detection at ${row.efficiency}` );
  }
} );

test ( 'rotating both settings together leaves the win rates alone', () => {
  near ( play ( 'alias', { pairs: 40_000, seed: 94, rotate: true } ).winRate, QUANTUM, 0.01, 'alias' );
  near ( play ( 'copy', { pairs: 40_000, seed: 94, rotate: true } ).winRate, 0.75, 0.01, 'copy' );
} );

test ( 'fold arrival and state-vector size', () => {
  assert.equal ( foldArrival ( Infinity ), 0 );
  assert.equal ( foldArrival ( 2 ), D );
  near ( stateVectorLog10Bytes ( 10 ), Math.log10 ( 16 * 1024 ), 1e-12, '10 qubits' );
} );

test ( 'the heap reuses a freed address and ignores an address it never gave out', () => {
  const host = new Host ( { seed: 95 } );
  const kept = host.alloc ();
  const dropped = host.alloc ();
  host.free ( dropped );
  host.free ( dropped );
  assert.equal ( host.live, 1, 'a second free changes nothing' );
  for ( const stray of [0, kept + 8, kept - 16, 0x8000, NaN] ) host.free ( stray );
  assert.equal ( host.live, 1, 'a stray address names no object' );
  assert.throws ( () => host.read ( dropped, 'r', SOURCE, 'Alice' ), /dangling pointer/ );
  assert.throws ( () => host.has ( kept + 8, 'r' ), /dangling pointer/ );
  for ( let i = 2; i < 1788; i++ ) host.alloc ();
  assert.equal ( host.alloc (), dropped, 'the counter wraps past the live address to the freed one' );
  assert.equal ( host.live, 1788 );
} );