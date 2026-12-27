// Ownermark core: hash files, sign/verify the manifest with Ed25519.
import { createHash, sign as edSign, verify as edVerify } from 'node:crypto';

export const MANIFEST_NAME = 'ownermark.json';
export const ALG = 'ed25519';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Bytes the signature covers: manifest minus `signature`, keys sorted.
export function signedBytes(manifest) {
  const { signature, ...rest } = manifest;
  return Buffer.from(canonical(rest), 'utf8');
}

function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

export function signManifest(manifest, privateKey) {
  return edSign(null, signedBytes(manifest), privateKey).toString('base64');
}

export function verifyManifest(manifest, publicKey) {
  try {
    return edVerify(null, signedBytes(manifest), publicKey, Buffer.from(manifest.signature, 'base64'));
  } catch {
    return false;
  }
}
