import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
// @ts-expect-error plain .mjs, no types
import { signManifest, verifyManifest, sha256, signedBytes } from '../src/lib.mjs';

const keys = () => generateKeyPairSync('ed25519');

function signed(privateKey: KeyObject) {
  const m = {
    project: 'example',
    builtAt: '2026-12-26T00:00:00.000Z',
    alg: 'ed25519',
    files: { 'index.html': sha256(Buffer.from('<html>')), 'app.js': sha256(Buffer.from('code')) },
    signature: '',
  };
  m.signature = signManifest(m, privateKey);
  return m;
}

describe('ownership proof', () => {
  it('verifies a manifest signed with the matching key', () => {
    const { publicKey, privateKey } = keys();
    assert.equal(verifyManifest(signed(privateKey), publicKey), true);
  });

  it('rejects a different public key', () => {
    const { privateKey } = keys();
    assert.equal(verifyManifest(signed(privateKey), keys().publicKey), false);
  });

  it('rejects any change to the signed fields', () => {
    const { publicKey, privateKey } = keys();
    const m = signed(privateKey);
    const tampered = { ...m, files: { ...m.files, 'app.js': sha256(Buffer.from('EVIL')) } };
    assert.equal(verifyManifest(tampered, publicKey), false);
  });

  it('rejects a missing or garbage signature without throwing', () => {
    const { publicKey, privateKey } = keys();
    const m = signed(privateKey);
    assert.equal(verifyManifest({ ...m, signature: undefined }, publicKey), false);
    assert.equal(verifyManifest({ ...m, signature: 'not-base64!' }, publicKey), false);
  });

  it('signs over sorted keys, so field order does not matter', () => {
    const a = signedBytes({ b: 2, a: { d: 4, c: 3 }, signature: 'x' }).toString();
    const b = signedBytes({ a: { c: 3, d: 4 }, b: 2 }).toString();
    assert.equal(a, b);
  });
});
