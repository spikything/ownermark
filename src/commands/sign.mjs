import { createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MANIFEST_NAME, PRIVATE_KEY_NAME, DOC_NAME, ALG, FORMAT_VERSION, sha256, signManifest, keyFingerprint, parseOwnerDoc, walk } from '../lib.mjs';
import { ignoreFilter, IGNORE_NAME } from '../ignore.mjs';
import { tick, safe } from '../ui.mjs';

export const KEY_ENV = 'OWNERMARK_KEY';

/** @type {import('../cli.mjs').Command['options']} */
export const options = {
  key: { type: 'string', short: 'k' },
  project: { type: 'string', short: 'p' },
  strict: { type: 'boolean' },
  ignore: { type: 'string', short: 'i', multiple: true },
};

export const help = `Usage: ownermark sign [dir] [options]

Hash every file in a build folder and write a signed ${MANIFEST_NAME} into it.
Author and repo from ./${DOC_NAME} are included as the owner.
Skips files the web server won't serve (.ht*, web.config, anything an .htaccess denies),
OS/VCS junk, and patterns in <dir>/${IGNORE_NAME} (gitignore-style, ! to un-ignore).

Arguments:
  dir                  Build folder (default: dist)

Options:
  -k, --key <path>     Private key file (default: ${KEY_ENV} env var, then ./${PRIVATE_KEY_NAME})
  -p, --project <name> Project name in the manifest (default: package.json name)
      --strict         Fail if no key is found (default: warn and skip, so keyless builds pass)
  -i, --ignore <glob>  Also skip files matching glob (repeatable)`;

/**
 * @param {Record<string, any>} values
 * @param {string[]} positionals
 */
export function run(values, positionals) {
  const r = sign({ dir: positionals[0], keyPath: values.key, project: values.project, strict: values.strict, ignore: values.ignore });
  if (r.skipped) {
    console.warn(`ownermark: no key (${KEY_ENV} or ${PRIVATE_KEY_NAME}) - skipped signing ${r.dir}`);
    return 0;
  }
  if (r.ignored.length) console.log(`skipped ${r.ignored.length} not served or ignored: ${safe(listed(r.ignored))}`);
  console.log(`hashed ${r.count} file${r.count === 1 ? '' : 's'} (sha256)`);
  console.log(`${tick(process.stdout)} signed -> ${r.path}`);
  if (r.owner) console.log(`  owner: ${safe([r.owner.author, r.owner.repo].filter(Boolean).join(' - '))}`);
  if (r.ownerWarning) console.warn(`ownermark: ${r.ownerWarning}`);
  return 0;
}

/**
 * @param {{ dir?: string, keyPath?: string, project?: string, strict?: boolean, ignore?: string[],
 *   cwd?: string, env?: Record<string, string | undefined>, date?: Date }} [opts]
 */
export function sign({ dir = 'dist', keyPath, project, strict = false, ignore = [], cwd = '.', env = process.env, date = new Date() } = {}) {
  const root = resolve(cwd, dir);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`${dir} is not a folder`);

  const privateKey = loadKey({ keyPath, cwd, env });
  if (!privateKey) {
    if (strict) throw new Error(`no key found: pass --key, set ${KEY_ENV}, or run 'ownermark init'`);
    return { skipped: true, dir, count: 0, path: '', ignored: [] };
  }

  const all = walk(root).filter((p) => p !== MANIFEST_NAME).sort();
  const leaked = all.find((p) => p.split('/').pop() === PRIVATE_KEY_NAME);
  if (leaked) throw new Error(`refusing to sign: private key found in build at ${leaked} - remove it`);
  const isIgnored = ignoreFilter(root, all, ignore);
  const ignored = all.filter(isIgnored);
  const paths = all.filter((p) => !isIgnored(p));
  if (!paths.length) throw new Error(`${dir} has no files to sign`);

  /** @type {Record<string, string>} */
  const files = {};
  for (const p of paths) files[p] = sha256(readFileSync(join(root, p)));

  const name = project ?? readPackageName(cwd);
  const keyId = keyFingerprint(createPublicKey(privateKey));
  const { owner, ownerWarning } = readOwner(cwd, keyId);
  const manifest = {
    ownermark: FORMAT_VERSION,
    ...(name && { project: name }),
    ...(owner && { owner }),
    builtAt: date.toISOString(),
    alg: ALG,
    keyId,
    files,
    signature: '',
  };
  manifest.signature = signManifest(manifest, privateKey);

  const path = join(dir, MANIFEST_NAME);
  writeFileSync(join(root, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n');
  return { skipped: false, dir, count: paths.length, path, manifest, owner, ownerWarning, ignored };
}

/** @param {string[]} paths */
function listed(paths, max = 5) {
  return paths.slice(0, max).join(', ') + (paths.length > max ? `, ...and ${paths.length - max} more` : '');
}

/**
 * Author and repo from the project's OWNERMARK.md, if it names the signing key.
 * @param {string} cwd
 * @param {string} keyId
 * @returns {{ owner: { author?: string, repo?: string } | null, ownerWarning: string }}
 */
function readOwner(cwd, keyId) {
  const path = join(cwd, DOC_NAME);
  if (!existsSync(path)) return { owner: null, ownerWarning: '' };
  const doc = parseOwnerDoc(readFileSync(path, 'utf8'));
  if (!doc.author && !doc.repo) return { owner: null, ownerWarning: '' };
  if (doc.keyId !== keyId) return { owner: null, ownerWarning: `${DOC_NAME} names a different key - owner not added to the manifest` };
  return { owner: { ...(doc.author && { author: doc.author }), ...(doc.repo && { repo: doc.repo }) }, ownerWarning: '' };
}

/** @param {{ keyPath?: string, cwd: string, env: Record<string, string | undefined> }} opts */
function loadKey({ keyPath, cwd, env }) {
  if (keyPath) return createPrivateKey(readFileSync(resolve(cwd, keyPath)));
  if (env[KEY_ENV]) return createPrivateKey(env[KEY_ENV]);
  const local = join(cwd, PRIVATE_KEY_NAME);
  return existsSync(local) ? createPrivateKey(readFileSync(local)) : null;
}

/** @param {string} cwd */
function readPackageName(cwd) {
  try {
    return JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).name || undefined;
  } catch {
    return undefined;
  }
}
