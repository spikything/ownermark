import { createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { MANIFEST_NAME, PRIVATE_KEY_NAME, ALG, sha256, signManifest, keyFingerprint } from '../lib.mjs';

export const FORMAT_VERSION = 1;
export const KEY_ENV = 'OWNERMARK_KEY';

/** @type {import('../cli.mjs').Command['options']} */
export const options = {
  key: { type: 'string', short: 'k' },
  project: { type: 'string', short: 'p' },
  strict: { type: 'boolean' },
};

export const help = `Usage: ownermark sign [dir] [options]

Hash every file in a build folder and write a signed ${MANIFEST_NAME} into it.

Arguments:
  dir                  Build folder (default: dist)

Options:
  -k, --key <path>     Private key file (default: ${KEY_ENV} env var, then ./${PRIVATE_KEY_NAME})
  -p, --project <name> Project name in the manifest (default: package.json name)
      --strict         Fail if no key is found (default: warn and skip, so keyless builds pass)`;

/**
 * @param {Record<string, any>} values
 * @param {string[]} positionals
 */
export function run(values, positionals) {
  const r = sign({ dir: positionals[0], keyPath: values.key, project: values.project, strict: values.strict });
  if (r.skipped) {
    console.warn(`ownermark: no key (${KEY_ENV} or ${PRIVATE_KEY_NAME}) - skipped signing ${r.dir}`);
    return 0;
  }
  console.log(`hashed ${r.count} file${r.count === 1 ? '' : 's'} (sha256)`);
  console.log(`✓ signed -> ${r.path}`);
  return 0;
}

/**
 * @param {{ dir?: string, keyPath?: string, project?: string, strict?: boolean,
 *   cwd?: string, env?: Record<string, string | undefined>, date?: Date }} [opts]
 */
export function sign({ dir = 'dist', keyPath, project, strict = false, cwd = '.', env = process.env, date = new Date() } = {}) {
  const root = resolve(cwd, dir);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`${dir} is not a folder`);

  const privateKey = loadKey({ keyPath, cwd, env });
  if (!privateKey) {
    if (strict) throw new Error(`no key found: pass --key, set ${KEY_ENV}, or run 'ownermark init'`);
    return { skipped: true, dir, count: 0, path: '' };
  }

  const paths = walk(root).filter((p) => p !== MANIFEST_NAME).sort();
  const leaked = paths.find((p) => p.split('/').pop() === PRIVATE_KEY_NAME);
  if (leaked) throw new Error(`refusing to sign: private key found in build at ${leaked} - remove it`);
  if (!paths.length) throw new Error(`${dir} has no files to sign`);

  /** @type {Record<string, string>} */
  const files = {};
  for (const p of paths) files[p] = sha256(readFileSync(join(root, p)));

  const name = project ?? readPackageName(cwd);
  const manifest = {
    ownermark: FORMAT_VERSION,
    ...(name && { project: name }),
    builtAt: date.toISOString(),
    alg: ALG,
    keyId: keyFingerprint(createPublicKey(privateKey)),
    files,
    signature: '',
  };
  manifest.signature = signManifest(manifest, privateKey);

  const path = join(dir, MANIFEST_NAME);
  writeFileSync(join(root, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n');
  return { skipped: false, dir, count: paths.length, path, manifest };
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

/**
 * Relative file paths under root, forward slashes.
 * @param {string} root
 * @param {string} [dir]
 * @param {string[]} [out]
 */
function walk(root, dir = root, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(root, p, out);
    else out.push(relative(root, p).split(sep).join('/'));
  }
  return out;
}
