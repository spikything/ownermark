// A hostile site signs its own manifest with its own key, which the victim then verifies against.
// Whatever it puts in the manifest or file names must never reach the terminal as control codes.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { init } from '../src/commands/init.mjs';
import { signManifest, keyFingerprint, sha256 } from '../src/lib.mjs';

const CLI = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const FAKE = '{✓} PROVEN 99/99 files match';
// Escape codes, bidi override, zero-width, separators, and a newline that forges a success line.
const PAYLOAD = `x\x1b[2J\x1b]0;pwned\x07\x9b31m\x7f‮gnp.exe​  \u{e0041}\r\n${FAKE}\ny`;

let dir: string;
let site: string;
let key: string;

const verify = (...args: string[]) => {
  const r = spawnSync(process.execPath, [CLI, 'verify', site, '--key', key, ...args], { encoding: 'utf8' });
  return { ...r, out: r.stdout + r.stderr };
};

/** Write a manifest validly signed by the site's own key. */
const publish = (fields: Record<string, unknown>) => {
  const privateKey = createPrivateKey(readFileSync(join(dir, 'ownermark-key.pem')));
  const m: Record<string, unknown> = {
    ownermark: 1,
    builtAt: '2026-01-01T00:00:00.000Z',
    alg: 'ed25519',
    keyId: keyFingerprint(createPublicKey(privateKey)),
    files: { 'index.html': sha256(Buffer.from('<html>')) },
    ...fields,
    signature: '',
  };
  m.signature = signManifest(m, privateKey);
  writeFileSync(join(site, 'ownermark.json'), JSON.stringify(m));
};

/** Only our own line breaks; no forged lines. */
const assertClean = (out: string) => {
  assert.doesNotMatch(out.replace(/\n/g, ''), UNSAFE, JSON.stringify(out));
  assert.doesNotMatch(out, /^\s*\{✓\} PROVEN 99/m);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ownermark-hostile-'));
  init({ dir, name: 'Mallory', repo: 'mallory/site' });
  site = join(dir, 'site');
  key = join(dir, 'ownermark-public.pem');
  mkdirSync(site);
  writeFileSync(join(site, 'index.html'), '<html>');
});

describe('verify output from a hostile site', () => {
  it('cleans project, owner and date on a proven build', () => {
    publish({ project: PAYLOAD, owner: { author: PAYLOAD, repo: PAYLOAD }, builtAt: PAYLOAD });
    const r = verify();
    assert.equal(r.status, 0, r.out);
    assertClean(r.out);
    assert.match(r.stdout, /Owner \(claimed\): x.*pwned/);
  });

  it('cleans file names on a failed build', () => {
    publish({ files: { [`${PAYLOAD}.html`]: sha256(Buffer.from('')), [`../${PAYLOAD}`]: sha256(Buffer.from('')) } });
    const r = verify();
    assert.equal(r.status, 1);
    assertClean(r.out);
    assert.match(r.stderr, /NOT PROVEN/);
  });

  it('cleans a forged key id in the failure reason', () => {
    publish({ keyId: PAYLOAD });
    const r = verify();
    assert.equal(r.status, 1);
    assertClean(r.out);
    assert.match(r.stderr, /signed by a different key/);
  });

  it('cleans parse errors that quote a malformed manifest', () => {
    writeFileSync(join(site, 'ownermark.json'), `{"a": ${PAYLOAD}`);
    const r = verify();
    assert.equal(r.status, 1);
    assertClean(r.out);
  });

  it('cleans the owner from a signed OWNERMARK.md fallback', () => {
    const doc = `- **Author:** ${PAYLOAD.replace(/\n/g, ' ')}\n- **Source of record:** ${PAYLOAD.replace(/\n/g, ' ')}\n`;
    writeFileSync(join(site, 'OWNERMARK.md'), doc);
    publish({ files: { 'index.html': sha256(Buffer.from('<html>')), 'OWNERMARK.md': sha256(Buffer.from(doc)) } });
    const r = verify();
    assert.equal(r.status, 0, r.out);
    assertClean(r.out);
    assert.match(r.stdout, /Owner \(claimed\): x/);
  });

  it('caps very long fields', () => {
    publish({ project: 'p'.repeat(100_000), owner: { author: 'a'.repeat(100_000) } });
    const r = verify();
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.split('\n').every((l) => l.length < 400), 'a printed line is too long');
  });

  it('escapes --json output but keeps the exact values', () => {
    publish({ project: PAYLOAD, owner: { author: PAYLOAD, repo: PAYLOAD } });
    const r = verify('--json');
    assert.equal(r.status, 0, r.out);
    assertClean(r.out);
    const json = JSON.parse(r.stdout);
    assert.equal(json.project, PAYLOAD);
    assert.equal(json.owner.author, PAYLOAD);
  });
});
