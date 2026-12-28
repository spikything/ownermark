import { createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { MANIFEST_NAME, PUBLIC_KEY_NAME, DOC_NAME, FORMAT_VERSION, sha256, verifyManifest, keyFingerprint, parseOwnerDoc, walk } from '../lib.mjs';
import { scanning, tick, cross, safe, safeJson, BULLET } from '../ui.mjs';

const CONCURRENCY = 8;
const TIMEOUT_MS = 15_000;
const MAX_LISTED = 20;

/** @type {import('../cli.mjs').Command['options']} */
export const options = {
  key: { type: 'string', short: 'k' },
  json: { type: 'boolean' },
};

export const help = `Usage: ownermark verify <dir|url> [options]

Check a build's ${MANIFEST_NAME} signature against a public key, then re-hash every listed file.
Shows the claimed owner from the signed manifest, or else from a signed ${DOC_NAME} in the build.
Exit 0 = proven, 1 = not proven.

Arguments:
  dir|url              Local build folder or live site URL

Options:
  -k, --key <path|url> Public key (default: ${PUBLIC_KEY_NAME} in <dir|url>, then ./)
      --json           Print the result as JSON`;

/**
 * @param {Record<string, any>} values
 * @param {string[]} positionals
 */
export async function run(values, positionals) {
  if (!positionals[0]) throw new Error(`missing <dir|url>\n\n${help}`);
  if (values.json) {
    const r = await verify({ target: positionals[0], key: values.key });
    console.log(safeJson(r));
    return r.ok ? 0 : 1;
  }
  const stop = scanning(process.stderr);
  /** @type {VerifyResult} */
  let r;
  try {
    r = await verify({ target: positionals[0], key: values.key });
  } finally {
    await stop();
  }
  if (r.ok) {
    console.log(`${tick(process.stdout)} PROVEN ${r.matched}/${r.total} files match`);
    console.log(`${BULLET} Signed ${safe(r.builtAt.slice(0, 10))} by key ${r.keyId.slice(0, 16)}...${r.project ? ` (${safe(r.project)})` : ''}`);
    if (r.owner) {
      console.log(`${BULLET} Owner (claimed): ${safe([r.owner.author, r.owner.repo].filter(Boolean).join(' - '))}`);
      if (!r.owner.keyMatches) console.log(`${BULLET} Warning: ${DOC_NAME} names a different key than the one that signed this build`);
    }
    if (r.keyFromTarget) {
      console.log(`${BULLET} Note: Key read from the target itself.`);
      console.log(`          To verify independently, pass --key with the key the owner publishes elsewhere.`);
      console.log(`          See: npx ownermark verify --help`);
    }
  } else {
    console.error(`${cross(process.stderr)} NOT PROVEN: ${safe(r.reason)}`);
    for (const p of r.problems.slice(0, MAX_LISTED)) console.error(`${BULLET} ${safe(p)}`);
    if (r.problems.length > MAX_LISTED) console.error(`${BULLET} ...and ${r.problems.length - MAX_LISTED} more`);
  }
  if (r.extra.length) console.log(`${BULLET} Note: ${r.extra.length} file(s) in the folder are not covered by the signature`);
  return r.ok ? 0 : 1;
}

/**
 * @typedef {{ author: string, repo: string, source: string, keyMatches: boolean }} Owner
 * @typedef {{ ok: boolean, reason: string, target: string, keyId: string, keyFromTarget: boolean, project: string,
 *   builtAt: string, total: number, matched: number, problems: string[], extra: string[],
 *   owner: Owner | null }} VerifyResult
 */

/**
 * @param {{ target: string, key?: string, cwd?: string }} opts
 * @returns {Promise<VerifyResult>}
 */
export async function verify({ target, key, cwd = '.' }) {
  const source = isUrl(target) ? urlSource(target) : dirSource(resolve(cwd, target), target);
  const { bytes, keyFromTarget } = await loadKey(key, source, target, cwd);
  const publicKey = createPublicKey(bytes);
  const keyId = keyFingerprint(publicKey);

  /** @type {VerifyResult} */
  const r = { ok: false, reason: '', target, keyId, keyFromTarget, project: '', builtAt: '', total: 0, matched: 0, problems: [], extra: [], owner: null };
  /** @param {string} reason */
  const fail = (reason) => Object.assign(r, { reason });

  let manifest;
  try {
    manifest = JSON.parse((await source.read(MANIFEST_NAME)).toString('utf8'));
  } catch (e) {
    return fail(`no readable ${MANIFEST_NAME} at ${target} (${/** @type {Error} */ (e).message})`);
  }
  if (!manifest || typeof manifest !== 'object' || typeof manifest.files !== 'object' || !manifest.files) {
    return fail(`${MANIFEST_NAME} is malformed`);
  }
  if (typeof manifest.ownermark === 'number' && manifest.ownermark > FORMAT_VERSION) {
    return fail(`${MANIFEST_NAME} uses format ${manifest.ownermark}; upgrade ownermark to check it`);
  }
  if (manifest.keyId && manifest.keyId !== keyId) {
    return fail(`signed by a different key (${String(manifest.keyId).slice(0, 16)}...), not ${keyId.slice(0, 16)}...`);
  }
  if (!verifyManifest(manifest, publicKey)) return fail('signature does not match this public key (forged, edited or wrong key)');

  /** @type {Record<string, string>} */
  const files = manifest.files;
  const names = Object.keys(files);
  Object.assign(r, { project: String(manifest.project ?? ''), builtAt: String(manifest.builtAt ?? ''), total: names.length });

  /** @type {Buffer | undefined} */
  let doc;
  await pool(names, CONCURRENCY, async (rel) => {
    if (!isSafePath(rel)) return r.problems.push(`${rel}: unsafe path`);
    try {
      const bytes = await source.read(rel);
      if (sha256(bytes) !== files[rel]) return r.problems.push(`${rel}: changed since signing`);
      r.matched++;
      if (rel === DOC_NAME) doc = bytes;
    } catch (e) {
      r.problems.push(`${rel}: missing (${/** @type {Error} */ (e).message})`);
    }
  });
  r.problems.sort();
  r.extra = source.list().filter((p) => p !== MANIFEST_NAME && !(p in files));

  if (r.problems.length) return fail(`${r.problems.length} of ${r.total} files do not match the signed build`);
  r.ok = true;
  // Signed manifest owner first, then a signed, unchanged OWNERMARK.md - an unsigned one could say anything.
  r.owner = manifestOwner(manifest.owner) ?? (doc ? docOwner(doc.toString('utf8'), keyId) : null);
  return r;
}

/**
 * @param {unknown} o
 * @returns {Owner | null}
 */
function manifestOwner(o) {
  if (!o || typeof o !== 'object') return null;
  const { author, repo } = /** @type {Record<string, unknown>} */ (o);
  const str = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : '');
  if (!str(author) && !str(repo)) return null;
  return { author: str(author), repo: str(repo), source: MANIFEST_NAME, keyMatches: true };
}

/**
 * @param {string} text
 * @param {string} keyId
 * @returns {Owner | null}
 */
function docOwner(text, keyId) {
  const doc = parseOwnerDoc(text);
  if (!doc.author && !doc.repo) return null;
  return { author: doc.author, repo: doc.repo, source: DOC_NAME, keyMatches: doc.keyId === keyId };
}

/** @param {string} s */
const isUrl =(s) => /^https?:\/\//i.test(s);

/** Relative, forward-slash, no `..` or empty segments. @param {string} p */
const isSafePath = (p) => !!p && !p.includes('\\') && !p.includes(':') && !p.split('/').some((s) => s === '' || s === '.' || s === '..');

/**
 * --key if given, else the target's own key, else ./ownermark-public.pem.
 * @param {string | undefined} key
 * @param {{ read: (rel: string) => Promise<Buffer> }} source
 * @param {string} target
 * @param {string} cwd
 * @returns {Promise<{ bytes: Buffer, keyFromTarget: boolean }>}
 */
async function loadKey(key, source, target, cwd) {
  if (key) {
    if (isUrl(key)) return { bytes: await fetchBytes(key), keyFromTarget: false };
    const path = resolve(cwd, key);
    if (!existsSync(path)) throw new Error(`public key not found: ${key} (pass --key <path|url>)`);
    return { bytes: readFileSync(path), keyFromTarget: false };
  }
  try {
    return { bytes: await source.read(PUBLIC_KEY_NAME), keyFromTarget: true };
  } catch {
    const path = resolve(cwd, PUBLIC_KEY_NAME);
    if (existsSync(path)) return { bytes: readFileSync(path), keyFromTarget: false };
    throw new Error(`public key not found in ${target} or ./${PUBLIC_KEY_NAME} (pass --key <path|url>)`);
  }
}

/** @param {string} url */
async function fetchBytes(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** @param {string} target */
function urlSource(target) {
  const base = target.replace(/[?#].*$/, '').replace(/\/?$/, '/');
  return {
    /** @param {string} rel */
    read: (rel) => fetchBytes(base + rel.split('/').map(encodeURIComponent).join('/')),
    /** @returns {string[]} */
    list: () => [],
  };
}

/**
 * @param {string} root
 * @param {string} label
 */
function dirSource(root, label) {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`${label} is not a folder or URL`);
  return {
    /** @param {string} rel */
    read: async (rel) => readFileSync(resolve(root, rel)),
    list: () => walk(root),
  };
}

/**
 * Run fn over items with at most `n` in flight.
 * @template T
 * @param {T[]} items
 * @param {number} n
 * @param {(item: T) => Promise<unknown>} fn
 */
async function pool(items, n, fn) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}
