import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const cli = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

describe('cli', () => {
  it('prints the package version', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const r = cli('--version');
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), pkg.version);
  });

  it('prints help with no args', () => {
    const r = cli();
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Usage: ownermark <command>/);
  });

  it('fails on an unknown command', () => {
    const r = cli('nope');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Unknown command: nope/);
  });

  it('fails cleanly on an unknown option', () => {
    const r = cli('init', '--bogus');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^ownermark: /);
  });

  it('runs init', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ownermark-cli-'));
    const r = cli('init', '--dir', dir, '--name', 'Jane', '--repo', 'jane/site');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Key fingerprint: [0-9a-f]{64}/);
    assert.ok(existsSync(join(dir, 'OWNERMARK.md')));
    assert.equal(cli('init', '--dir', dir).status, 1);
  });

  it('runs sign and verify', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ownermark-cli-'));
    cli('init', '--dir', dir, '--name', 'Jane', '--repo', 'jane/site');
    mkdirSync(join(dir, 'out'));
    writeFileSync(join(dir, 'out', 'index.html'), '<html>');
    const r = cli('sign', join(dir, 'out'), '--key', join(dir, 'ownermark-key.pem'));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /hashed 1 file \(sha256\)/);
    assert.ok(existsSync(join(dir, 'out', 'ownermark.json')));

    const key = join(dir, 'ownermark-public.pem');
    const ok = cli('verify', join(dir, 'out'), '--key', key);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /PROVEN 1\/1 files match/);

    writeFileSync(join(dir, 'out', 'index.html'), '<evil>');
    const bad = cli('verify', join(dir, 'out'), '--key', key);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /NOT PROVEN/);
    assert.equal(JSON.parse(cli('verify', join(dir, 'out'), '--key', key, '--json').stdout).ok, false);
  });
});
