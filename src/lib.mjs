// Ownermark core: hash files, sign/verify the manifest with Ed25519.
import { createHash, sign as edSign, verify as edVerify } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** @typedef {import('node:crypto').KeyObject} KeyObject */
/** @typedef {{ signature?: string, [key: string]: unknown }} Manifest */

export const MANIFEST_NAME = 'ownermark.json';
export const PRIVATE_KEY_NAME = 'ownermark-key.pem';
export const PUBLIC_KEY_NAME = 'ownermark-public.pem';
export const DOC_NAME = 'OWNERMARK.md';
// Placeholder init writes for unknown author/repo.
export const UNSET = '_(not set - edit this line)_';
export const ALG = 'ed25519';
export const FORMAT_VERSION = 1;

/** @param {Uint8Array} bytes */
export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Author, repo, key fingerprint and creation date from an OWNERMARK.md written by init. Unset fields are ''.
 * @param {string} text
 */
export function parseOwnerDoc(text) {
  /** @param {string} label */
  const field = (label) => {
    const v = text.match(new RegExp(`^- \\*\\*${label}:\\*\\*(.*)$`, 'm'))?.[1].trim() ?? '';
    return v === UNSET ? '' : v;
  };
  return {
    author: field('Author'),
    repo: field('Source of record'),
    keyId: field('Public key SHA-256 \\(SPKI/DER\\)').replace(/`/g, ''),
    created: field('Key created'),
  };
}

/**
 * Key ID: sha256 of the public key (SPKI/DER).
 * @param {KeyObject} publicKey
 */
export function keyFingerprint(publicKey) {
  return sha256(publicKey.export({ type: 'spki', format: 'der' }));
}

/**
 * Bytes the signature covers: manifest minus `signature`, keys sorted.
 * @param {Manifest} manifest
 */
export function signedBytes(manifest) {
  const { signature, ...rest } = manifest;
  return Buffer.from(canonical(rest), 'utf8');
}

/**
 * @param {unknown} v
 * @returns {string}
 */
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') {
    const o = /** @type {Record<string, unknown>} */ (v);
    return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

/**
 * @param {Manifest} manifest
 * @param {KeyObject} privateKey
 */
export function signManifest(manifest, privateKey) {
  return edSign(null, signedBytes(manifest), privateKey).toString('base64');
}

/**
 * @param {Manifest} manifest
 * @param {KeyObject} publicKey
 */
export function verifyManifest(manifest, publicKey) {
  try {
    return edVerify(null, signedBytes(manifest), publicKey, Buffer.from(manifest.signature ?? '', 'base64'));
  } catch {
    return false;
  }
}

/**
 * Relative file paths under root, forward slashes.
 * @param {string} root
 * @param {string} [dir]
 * @param {string[]} [out]
 */
export function walk(root, dir = root, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(root, p, out);
    else out.push(relative(root, p).split(sep).join('/'));
  }
  return out;
}
