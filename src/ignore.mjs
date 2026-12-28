// Which build files to leave out of the signature: ones the web server won't serve, or the user lists.
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

export const IGNORE_NAME = '.ownermarkignore';

// Denied by common servers (Apache .ht*, IIS web.config), or OS/VCS junk.
export const DEFAULT_IGNORE = ['.ht*', 'web.config', '.DS_Store', 'Thumbs.db', 'desktop.ini', '.git/', '.svn/', '.hg/', IGNORE_NAME];

// Blocks that don't change whether a deny inside them applies.
const TRANSPARENT = new Set(['ifmodule', 'ifversion', 'ifdefine', 'requireall']);
const DENY = /^(require\s+all\s+denied|deny\s+from\s+all)\s*$/i;

/** @typedef {{ test: (p: string) => boolean, negate: boolean }} Rule */

/** @param {string} s */
const escapeRe = (s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');

/** Glob -> regex source: `**` any path, `*` and `?` within one segment. @param {string} glob */
function globSource(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        out += '(?:.*/)?';
      } else out += '.*';
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += escapeRe(c);
  }
  return out;
}

/**
 * One gitignore-style line: `name` matches at any depth, `a/b` or `/a` from the root,
 * `dir/` a folder's contents, `!` un-ignores.
 * @param {string} line
 * @returns {Rule | null}
 */
export function globRule(line) {
  let p = line.trim();
  if (!p || p.startsWith('#')) return null;
  const negate = p.startsWith('!');
  if (negate) p = p.slice(1);
  const dirOnly = p.endsWith('/');
  p = p.replace(/\/+$/, '');
  const anchored = p.includes('/');
  p = p.replace(/^\/+/, '');
  if (!p) return null;
  const re = new RegExp(`^${anchored ? '' : '(?:.*/)?'}${globSource(p)}${dirOnly ? '/.*' : '(?:/.*)?'}$`);
  return { test: (path) => re.test(path), negate };
}

/**
 * Files an .htaccess denies outright: `<Files>`/`<FilesMatch>` blocks, or the whole folder,
 * with `Require all denied` or `Deny from all`. Conditional rules (rewrites, `<If>`) are left alone.
 * @param {string} text
 * @param {string} dir Folder holding the .htaccess, '' or ending in '/'
 * @returns {Rule[]}
 */
export function htaccessRules(text, dir) {
  /** @type {Rule[]} */
  const rules = [];
  /** @type {{ name: string, match: ((base: string) => boolean) | null, denied: boolean }[]} */
  const stack = [];
  const under = (/** @type {string} */ p) => p.startsWith(dir);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const close = line.match(/^<\/(\w+)\s*>$/);
    if (close) {
      const block = stack.pop();
      if (block?.denied && block.match) {
        const match = block.match;
        rules.push({ test: (p) => under(p) && match(posix.basename(p)), negate: false });
      }
      continue;
    }
    const open = line.match(/^<(\w+)(?:\s+(.*?))?\s*>$/);
    if (open) {
      const name = open[1].toLowerCase();
      stack.push({ name, match: name === 'files' || name === 'filesmatch' ? filesMatcher(name, open[2] ?? '') : null, denied: false });
      continue;
    }
    if (!DENY.test(line)) continue;
    const scope = stack.filter((b) => !TRANSPARENT.has(b.name));
    if (!scope.length) rules.push({ test: under, negate: false });
    else if (scope.length === 1 && scope[0].match) scope[0].denied = true;
  }
  return rules;
}

/**
 * @param {string} name 'files' or 'filesmatch'
 * @param {string} arg
 * @returns {((base: string) => boolean) | null}
 */
function filesMatcher(name, arg) {
  let regex = name === 'filesmatch';
  let a = arg.trim();
  if (!regex && a.startsWith('~')) {
    regex = true;
    a = a.slice(1).trim();
  }
  a = a.replace(/^"(.*)"$/, '$1');
  try {
    const re = regex ? new RegExp(a) : new RegExp(`^${globSource(a)}$`);
    return (base) => re.test(base);
  } catch {
    return null;
  }
}

/**
 * Ignore test for a build folder: defaults, then each .htaccess, then ./.ownermarkignore, then `extra`.
 * Last matching rule wins.
 * @param {string} root
 * @param {string[]} paths Relative paths in the build
 * @param {string[]} [extra]
 * @returns {(p: string) => boolean}
 */
export function ignoreFilter(root, paths, extra = []) {
  /** @type {(Rule | null)[]} */
  const rules = DEFAULT_IGNORE.map(globRule);
  for (const p of paths) {
    if (posix.basename(p) !== '.htaccess') continue;
    const dir = posix.dirname(p);
    rules.push(...htaccessRules(readFileSync(join(root, p), 'utf8'), dir === '.' ? '' : dir + '/'));
  }
  const file = join(root, IGNORE_NAME);
  if (existsSync(file)) rules.push(...readFileSync(file, 'utf8').split(/\r?\n/).map(globRule));
  rules.push(...extra.map(globRule));
  const active = /** @type {Rule[]} */ (rules.filter(Boolean));
  return (p) => active.reduce((ignored, r) => (r.test(p) ? !r.negate : ignored), false);
}
