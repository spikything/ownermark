import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey } from 'node:crypto';
import { sign, KEY_ENV } from '../src/commands/sign.mjs';
import { init } from '../src/commands/init.mjs';
import { verifyManifest, sha256, keyFingerprint } from '../src/lib.mjs';

let cwd: string;
const publicKey = () => createPublicKey(readFileSync(join(cwd, 'ownermark-public.pem')));
const readManifest = () => JSON.parse(readFileSync(join(cwd, 'dist', 'ownermark.json'), 'utf8'));

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'ownermark-sign-'));
  init({ dir: cwd, name: 'Jane', repo: 'jane/site' });
  mkdirSync(join(cwd, 'dist', 'assets'), { recursive: true });
  writeFileSync(join(cwd, 'dist', 'index.html'), '<html>');
  writeFileSync(join(cwd, 'dist', 'assets', 'app.js'), 'code');
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'jane-site' }));
});

describe('sign', () => {
  it('writes a manifest that verifies with the public key', () => {
    const r = sign({ cwd, env: {} });
    assert.equal(r.count, 2);
    const m = readManifest();
    assert.equal(verifyManifest(m, publicKey()), true);
    assert.equal(m.ownermark, 1);
    assert.equal(m.alg, 'ed25519');
    assert.equal(m.project, 'jane-site');
    assert.equal(m.keyId, keyFingerprint(publicKey()));
  });

  it('adds the owner from OWNERMARK.md to the signed manifest', () => {
    const r = sign({ cwd, env: {} });
    assert.deepEqual(readManifest().owner, { author: 'Jane', repo: 'https://github.com/jane/site' });
    assert.equal(r.ownerWarning, '');
  });

  it('leaves owner out without OWNERMARK.md, or when it names another key', () => {
    const doc = readFileSync(join(cwd, 'OWNERMARK.md'), 'utf8');
    rmSync(join(cwd, 'OWNERMARK.md'));
    sign({ cwd, env: {} });
    assert.equal('owner' in readManifest(), false);

    writeFileSync(join(cwd, 'OWNERMARK.md'), doc.replace(/`[0-9a-f]{64}`/, '`' + '0'.repeat(64) + '`'));
    const r = sign({ cwd, env: {} });
    assert.equal('owner' in readManifest(), false);
    assert.match(r.ownerWarning ?? '', /different key/);
  });

  it('hashes every file with forward-slash paths', () => {
    sign({ cwd, env: {} });
    assert.deepEqual(readManifest().files, {
      'assets/app.js': sha256(Buffer.from('code')),
      'index.html': sha256(Buffer.from('<html>')),
    });
  });

  it('does not hash its own manifest when re-signing', () => {
    sign({ cwd, env: {} });
    const r = sign({ cwd, env: {} });
    assert.equal(r.count, 2);
    assert.ok(!('ownermark.json' in readManifest().files));
  });

  it('reads the key from env, then --key, over the local file', () => {
    const other = mkdtempSync(join(tmpdir(), 'ownermark-other-'));
    init({ dir: other, name: 'X', repo: 'x/y' });
    const otherPem = readFileSync(join(other, 'ownermark-key.pem'), 'utf8');
    const otherPub = createPublicKey(readFileSync(join(other, 'ownermark-public.pem')));

    sign({ cwd, env: { [KEY_ENV]: otherPem } });
    assert.equal(verifyManifest(readManifest(), otherPub), true);

    sign({ cwd, env: {}, keyPath: join(other, 'ownermark-key.pem') });
    assert.equal(verifyManifest(readManifest(), otherPub), true);
  });

  it('skips without a key, or fails with strict', () => {
    const bare = mkdtempSync(join(tmpdir(), 'ownermark-bare-'));
    mkdirSync(join(bare, 'dist'));
    writeFileSync(join(bare, 'dist', 'a.txt'), 'a');
    assert.equal(sign({ cwd: bare, env: {} }).skipped, true);
    assert.throws(() => sign({ cwd: bare, env: {}, strict: true }), /no key found/);
  });

  it('skips files the server will not serve or the user ignores', () => {
    writeFileSync(join(cwd, 'dist', '.htaccess'), '<Files "state.json">\n  Require all denied\n</Files>\n');
    writeFileSync(join(cwd, 'dist', 'state.json'), '{}');
    writeFileSync(join(cwd, 'dist', '.ownermarkignore'), '*.map\n');
    writeFileSync(join(cwd, 'dist', 'assets', 'app.js.map'), '{}');
    writeFileSync(join(cwd, 'dist', 'notes.txt'), 'x');
    const r = sign({ cwd, env: {}, ignore: ['notes.txt'] });
    assert.deepEqual(Object.keys(readManifest().files), ['assets/app.js', 'index.html']);
    assert.deepEqual(r.ignored, ['.htaccess', '.ownermarkignore', 'assets/app.js.map', 'notes.txt', 'state.json']);
  });

  it('refuses a private key in the build even when ignored', () => {
    writeFileSync(join(cwd, 'dist', 'ownermark-key.pem'), 'oops');
    assert.throws(() => sign({ cwd, env: {}, ignore: ['*.pem'] }), /private key found/);
  });

  it('fails when every file is ignored', () => {
    assert.throws(() => sign({ cwd, env: {}, ignore: ['*'] }), /no files to sign/);
  });

  it('refuses to sign a build containing the private key', () => {
    writeFileSync(join(cwd, 'dist', 'assets', 'ownermark-key.pem'), 'oops');
    assert.throws(() => sign({ cwd, env: {} }), /private key found in build at assets\/ownermark-key.pem/);
  });

  it('fails on a missing or empty folder', () => {
    assert.throws(() => sign({ cwd, env: {}, dir: 'nope' }), /nope is not a folder/);
    mkdirSync(join(cwd, 'empty'));
    assert.throws(() => sign({ cwd, env: {}, dir: 'empty' }), /no files to sign/);
  });

  it('uses --project over package.json name', () => {
    sign({ cwd, env: {}, project: 'custom' });
    assert.equal(readManifest().project, 'custom');
  });
});
