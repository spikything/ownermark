import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { init, normalizeRepo } from '../src/commands/init.mjs';
import { DOC_NAME } from '../src/lib.mjs';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ownermark-'));
});

const read = (name: string) => readFileSync(join(dir, name), 'utf8');

describe('init', () => {
  it('writes a matching keypair', () => {
    init({ dir, name: 'Jane', repo: 'jane/site' });
    const priv = createPrivateKey(read('ownermark-key.pem'));
    const pub = createPublicKey(read('ownermark-public.pem'));
    const msg = Buffer.from('nonce');
    assert.equal(verify(null, msg, pub, sign(null, msg, priv)), true);
  });

  it('fills OWNERMARK.md from options', () => {
    const r = init({ dir, name: 'Jane <jane@example.com>', repo: 'git@github.com:jane/site.git', date: new Date('2026-01-02') });
    const doc = read(DOC_NAME);
    assert.match(doc, /\*\*Author:\*\* Jane <jane@example.com>/);
    assert.match(doc, /\*\*Source of record:\*\* https:\/\/github.com\/jane\/site\n/);
    assert.match(doc, /\*\*Key created:\*\* 2026-01-02/);
    assert.ok(doc.includes(r.fingerprint));
    assert.doesNotMatch(doc, /\{\{\w+\}\}/);
  });

  it('reads author and repo from package.json', () => {
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ author: { name: 'Jane', email: 'j@x.dev' }, repository: { url: 'git+https://github.com/jane/site.git' } }),
    );
    const r = init({ dir });
    assert.equal(r.author, 'Jane <j@x.dev>');
    assert.equal(r.repo, 'https://github.com/jane/site');
  });

  it('refuses to overwrite keys without force', () => {
    init({ dir, name: 'Jane', repo: 'jane/site' });
    const before = read('ownermark-key.pem');
    assert.throws(() => init({ dir, name: 'Jane', repo: 'jane/site' }), /already exists/);
    assert.equal(read('ownermark-key.pem'), before);
    init({ dir, name: 'Jane', repo: 'jane/site', force: true });
    assert.notEqual(read('ownermark-key.pem'), before);
  });

  it('adds the private key to .gitignore once', () => {
    writeFileSync(join(dir, '.gitignore'), 'node_modules/');
    assert.equal(init({ dir, name: 'Jane', repo: 'jane/site' }).gitignored, true);
    assert.equal(init({ dir, name: 'Jane', repo: 'jane/site', force: true }).gitignored, false);
    assert.equal(read('.gitignore').match(/^ownermark-key\.pem$/gm)?.length, 1);
    assert.match(read('.gitignore'), /^node_modules\/\n/);
  });

  it('skips .gitignore when a pattern already covers the key', () => {
    writeFileSync(join(dir, '.gitignore'), '*.pem\n');
    assert.equal(init({ dir, name: 'Jane', repo: 'jane/site' }).gitignored, false);
  });

  it('reuses a key from another project, keeping its creation date', () => {
    const old = join(dir, 'old');
    const first = init({ dir: old, name: 'Jane', repo: 'jane/old', date: new Date('2025-03-04') });
    const next = join(dir, 'next');
    const r = init({ dir: next, name: 'Jane', repo: 'jane/next', key: join(old, 'ownermark-key.pem') });
    assert.equal(r.fingerprint, first.fingerprint);
    assert.equal(r.created, '2025-03-04');
    assert.equal(read('next/ownermark-public.pem'), read('old/ownermark-public.pem'));
    const doc = read(`next/${DOC_NAME}`);
    assert.match(doc, /\*\*Key created:\*\* 2025-03-04/);
    assert.match(doc, /\*\*Source of record:\*\* https:\/\/github.com\/jane\/next\n/);
  });

  it('reuses a key with no OWNERMARK.md beside it', () => {
    init({ dir: join(dir, 'old'), name: 'Jane', repo: 'jane/old' });
    writeFileSync(join(dir, 'loose-key.pem'), read('old/ownermark-key.pem'));
    const r = init({ dir: join(dir, 'next'), key: join(dir, 'loose-key.pem'), date: new Date('2026-01-02') });
    assert.equal(r.created, '');
    assert.match(read(`next/${DOC_NAME}`), /\*\*Key created:\*\* 2026-01-02/);
  });

  it('accepts a reused key already in place, refuses a different one', () => {
    const first = init({ dir, name: 'Jane', repo: 'jane/site', date: new Date('2025-03-04') });
    const own = join(dir, 'ownermark-key.pem');
    const r = init({ dir, name: 'Jane', repo: 'jane/site', key: own });
    assert.equal(r.fingerprint, first.fingerprint);
    assert.equal(r.created, '2025-03-04');
    const other = join(dir, 'other');
    init({ dir: other });
    assert.throws(() => init({ dir, key: join(other, 'ownermark-key.pem') }), /already exists/);
  });

  it('rejects a missing or non-Ed25519 key', () => {
    assert.throws(() => init({ dir, key: join(dir, 'nope.pem') }), /key not found/);
    writeFileSync(join(dir, 'junk.pem'), 'junk');
    assert.throws(() => init({ dir, key: join(dir, 'junk.pem') }), /not a private key/);
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
    writeFileSync(join(dir, 'rsa.pem'), rsa);
    assert.throws(() => init({ dir, key: join(dir, 'rsa.pem') }), /not an Ed25519 key/);
    assert.equal(existsSync(join(dir, 'ownermark-key.pem')), false);
  });

  it('creates the target dir', () => {
    const sub = join(dir, 'keys');
    init({ dir: sub, name: 'Jane', repo: 'jane/site' });
    assert.ok(existsSync(join(sub, 'ownermark-key.pem')));
  });
});

describe('normalizeRepo', () => {
  const cases: [string, string][] = [
    ['git+https://github.com/a/b.git', 'https://github.com/a/b'],
    ['git@github.com:a/b.git', 'https://github.com/a/b'],
    ['ssh://git@gitlab.com/a/b.git', 'https://gitlab.com/a/b'],
    ['a/b', 'https://github.com/a/b'],
    ['gitlab:a/b', 'https://gitlab.com/a/b'],
    ['git://github.com/a/b.git', 'https://github.com/a/b'],
    ['', ''],
  ];
  for (const [input, want] of cases) it(`${input || '(empty)'} -> ${want || '(empty)'}`, () => assert.equal(normalizeRepo(input), want));
});
