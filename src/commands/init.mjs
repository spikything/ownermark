import { generateKeyPairSync, createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { keyFingerprint, parseOwnerDoc, PRIVATE_KEY_NAME, PUBLIC_KEY_NAME, DOC_NAME, UNSET } from '../lib.mjs';
import { tick } from '../ui.mjs';

/** @typedef {import('node:crypto').KeyObject} KeyObject */

/** @type {import('../cli.mjs').Command['options']} */
export const options = {
  dir: { type: 'string', short: 'd' },
  name: { type: 'string' },
  repo: { type: 'string' },
  key: { type: 'string', short: 'k' },
  force: { type: 'boolean', short: 'f' },
};

export const help = `Usage: ownermark init [options]

Create an Ed25519 keypair and ${DOC_NAME}.

Options:
  -d, --dir <path>   Where to write files (default: current folder)
      --name <text>  Author, e.g. "Jane Doe <jane@example.com>" (default: package.json, then git)
      --repo <url>   Source repo URL (default: package.json, then git remote)
  -k, --key <path>   Reuse this private key instead of making a new one (e.g. from another project)
  -f, --force        Replace existing keys (invalidates every earlier proof)`;

/** @param {Record<string, any>} values */
export function run(values) {
  const r = init(values);
  const reused = values.key ? `, reused from ${values.key}` : '';
  console.log(`${tick(process.stdout)} ${PRIVATE_KEY_NAME}    (secret - never commit or publish${reused})`);
  console.log(`${tick(process.stdout)} ${PUBLIC_KEY_NAME} (publish this)`);
  console.log(`${tick(process.stdout)} ${DOC_NAME}`);
  if (r.gitignored) console.log(`${tick(process.stdout)} .gitignore           (added ${PRIVATE_KEY_NAME})`);
  console.log(`\nKey fingerprint: ${r.fingerprint}`);
  if (!r.author || !r.repo) console.log(`Fill in the missing author/repo in ${DOC_NAME}.`);
  if (values.key && !r.created) console.log(`Set "Key created" in ${DOC_NAME} to the date the key was first made.`);
  return 0;
}

/**
 * Create keypair (or reuse `key`), OWNERMARK.md and .gitignore entry in `dir`.
 * `created` is the reused key's date from the OWNERMARK.md beside it, if found.
 * @param {{ dir?: string, name?: string, repo?: string, key?: string, force?: boolean, date?: Date }} [opts]
 */
export function init({ dir = '.', name, repo, key, force = false, date = new Date() } = {}) {
  const keyPath = join(dir, PRIVATE_KEY_NAME);
  const reused = key ? loadKey(key) : null;
  if (existsSync(keyPath) && !force && !(reused && sameKey(keyPath, reused))) {
    throw new Error(`${keyPath} already exists. Use --force to replace it (invalidates every earlier proof).`);
  }
  // Read before anything is written: the doc beside `key` may be the one about to be replaced.
  const created = key && reused ? createdDate(dirname(key), keyFingerprint(createPublicKey(reused))) : '';
  mkdirSync(dir, { recursive: true });

  const privateKey = reused ?? generateKeyPairSync('ed25519').privateKey;
  const publicKey = createPublicKey(privateKey);
  writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(join(dir, PUBLIC_KEY_NAME), publicKey.export({ type: 'spki', format: 'pem' }));
  const fingerprint = keyFingerprint(publicKey);

  const author = name ?? detectAuthor(dir);
  const repoUrl = repo ? normalizeRepo(repo) : detectRepo(dir);
  const templateUrl = new URL('../templates/OWNERMARK.md', import.meta.url);
  const template = readFileSync(templateUrl, 'utf8').replace(/\r\n/g, '\n');
  /** @type {Record<string, string>} */
  const vars = { author: author || UNSET, repo: repoUrl || UNSET, fingerprint, date: created || date.toISOString().slice(0, 10) };
  writeFileSync(join(dir, DOC_NAME), template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? ''));

  return { fingerprint, author, repo: repoUrl, created, gitignored: ensureGitignored(dir) };
}

/** @param {string} path */
function loadKey(path) {
  if (!existsSync(path)) throw new Error(`key not found: ${path}`);
  /** @type {KeyObject} */
  let k;
  try {
    k = createPrivateKey(readFileSync(path));
  } catch {
    throw new Error(`${path} is not a private key`);
  }
  if (k.asymmetricKeyType !== 'ed25519') throw new Error(`${path} is not an Ed25519 key`);
  return k;
}

/**
 * @param {string} path
 * @param {KeyObject} key
 */
function sameKey(path, key) {
  try {
    return keyFingerprint(createPublicKey(createPrivateKey(readFileSync(path)))) === keyFingerprint(createPublicKey(key));
  } catch {
    return false;
  }
}

/**
 * "Key created" from an OWNERMARK.md in `dir` naming `fingerprint`, else ''.
 * @param {string} dir
 * @param {string} fingerprint
 */
function createdDate(dir, fingerprint) {
  const path = join(dir, DOC_NAME);
  if (!existsSync(path)) return '';
  const doc = parseOwnerDoc(readFileSync(path, 'utf8'));
  return doc.keyId === fingerprint && /^\d{4}-\d{2}-\d{2}$/.test(doc.created) ? doc.created : '';
}

/** @param {string} dir */
function readPackage(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * @param {string} dir
 * @param {string[]} args
 */
function git(dir, args) {
  try {
    return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** @param {string} dir */
function detectAuthor(dir) {
  const a = readPackage(dir).author;
  if (typeof a === 'string' && a) return a;
  if (a?.name) return a.email ? `${a.name} <${a.email}>` : a.name;
  const gitName = git(dir, ['config', 'user.name']);
  const gitEmail = git(dir, ['config', 'user.email']);
  return gitName && gitEmail ? `${gitName} <${gitEmail}>` : gitName;
}

/** @param {string} dir */
function detectRepo(dir) {
  const r = readPackage(dir).repository;
  const url = typeof r === 'string' ? r : r?.url;
  return normalizeRepo(url || git(dir, ['remote', 'get-url', 'origin']));
}

/** @type {Record<string, string>} */
const HOSTS = { github: 'github.com', gitlab: 'gitlab.com', bitbucket: 'bitbucket.org' };

/**
 * npm/git repo forms -> browsable https URL.
 * @param {string} url
 */
export function normalizeRepo(url) {
  if (!url) return '';
  const u = url.trim().replace(/^git\+/, '').replace(/\.git$/, '');
  const ssh = u.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/](.+)$/);
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`;
  const short = u.match(/^(?:(github|gitlab|bitbucket):)?([\w.-]+\/[\w.-]+)$/);
  if (short) return `https://${HOSTS[short[1] || 'github']}/${short[2]}`;
  return u.replace(/^git:\/\//, 'https://');
}

/**
 * Add the private key to .gitignore unless already covered. Returns true if added.
 * @param {string} dir
 */
function ensureGitignored(dir) {
  const path = join(dir, '.gitignore');
  const existing = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const covered = existing.split(/\r?\n/).some((l) => [PRIVATE_KEY_NAME, '*.pem', '*-key.pem'].includes(l.trim()));
  if (covered) return false;
  const sep = existing && !existing.endsWith('\n') ? '\n' : '';
  appendFileSync(path, `${sep}# Ownermark private key - never commit\n${PRIVATE_KEY_NAME}\n`);
  return true;
}
