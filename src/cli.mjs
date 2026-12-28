#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { safe } from './ui.mjs';

/**
 * @typedef {{
 *   options: NonNullable<import('node:util').ParseArgsConfig['options']>,
 *   help: string,
 *   run: (values: Record<string, any>, positionals: string[]) => number | Promise<number>,
 * }} Command
 */

/** @type {Record<string, () => Promise<Command>>} */
const COMMANDS = {
  init: () => import('./commands/init.mjs'),
  sign: () => import('./commands/sign.mjs'),
  verify: () => import('./commands/verify.mjs'),
};

const HELP = `Usage: ownermark <command> [options]

Commands:
  init      Create a signing keypair and OWNERMARK.md
  sign      Sign a build folder
  verify    Verify a folder or live site

Options:
  -h, --help     Show help
  -v, --version  Show version

Run 'ownermark <command> --help' for command options.`;

/** @param {string[]} argv */
export async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help') {
    console.log(HELP);
    return 0;
  }
  if (cmd === '-v' || cmd === '--version') {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  const load = COMMANDS[cmd];
  if (!load) {
    console.error(`Unknown command: ${cmd}\n\n${HELP}`);
    return 1;
  }
  const command = await load();
  const { values, positionals } = parseArgs({
    args: rest,
    options: { ...command.options, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(command.help);
    return 0;
  }
  return command.run(values, positionals);
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (err) => {
    // Messages can carry untrusted text (e.g. fetched content); keep only their own line breaks.
    const msg = String(err?.message ?? err).split('\n').map((l) => safe(l, Infinity)).join('\n');
    console.error(`ownermark: ${msg}`);
    process.exitCode = 1;
  },
);
