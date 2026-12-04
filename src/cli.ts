#!/usr/bin/env node
/**
 * toyverse: print the full report.
 *
 *   toyverse              default run, a few seconds
 *   toyverse --quick      fewer pairs, under a second
 *   toyverse --seed 7     a different seed (or --seed=7), from 0 to 4294967295
 */

import { report } from './report.js';

const USAGE = 'usage: toyverse [--quick] [--seed N]';

function fail ( message: string ): never {
  console.error ( `${message}\n${USAGE}` );
  process.exit ( 2 );
}

let quick = false;
let seedText: string | undefined;
const args = process.argv.slice ( 2 );
for ( let i = 0; i < args.length; i++ ) {
  const arg = args[i];
  if ( arg === '--help' || arg === '-h' ) {
    console.log ( USAGE );
    process.exit ( 0 );
  } else if ( arg === '--quick' ) {
    quick = true;
  } else if ( arg === '--seed' ) {
    if ( i + 1 >= args.length ) fail ( '--seed needs a value' );
    seedText = args[++i];
  } else if ( arg.startsWith ( '--seed=' ) ) {
    seedText = arg.slice ( '--seed='.length );
  } else {
    fail ( `unknown argument '${arg}'` );
  }
}
// The generator keeps 32 bits of its seed, so a larger one would run as a different seed than the report prints.
const SEED_RULE = '--seed takes an integer from 0 to 4294967295';
if ( seedText !== undefined && !/^\d+$/.test ( seedText ) ) fail ( SEED_RULE );
const seed = seedText === undefined ? 1 : Number ( seedText );
if ( seed > 0xffffffff ) fail ( SEED_RULE );
for ( const line of report ( { quick, seed } ) ) console.log ( line );