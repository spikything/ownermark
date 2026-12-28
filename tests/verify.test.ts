import { describe, it, beforeEach, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrivateKey } from 'node:crypto';
import { verify } from '../src/commands/verify.mjs';
import { sign } from '../src/commands/sign.mjs';
import { init } from '../src/commands/init.mjs';
import { signManifest } from '../src/lib.mjs';

let cwd: string;
const dist = (...p: string[]) => join(cwd, 'dist', ...p);
const manifestPath = () => dist('ownermark.json');
const readManifest = () => JSON.parse(readFileSync(manifestPath(), 'utf8'));
const writeManifest = (m: object) => writeFileSync(manifestPath(), JSON.stringify(m));
const resign = (m: Record<string, unknown>) => {
  m.signature = signManifest(m, createPrivateKey(readFileSync(join(cwd, 'ownermark-key.pem'))));
  writeManifest(m);
};
const check = () => verify({ target: 'dist', cwd });

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'ownermark-verify-'));
  init({ dir: cwd, name: 'Jane', repo: 'jane/site' });
  mkdirSync(dist('assets'), { recursive: true });
  writeFileSync(dist('index.html'), '<html>');
  writeFileSync(dist('assets', 'my app.js'), 'code');
  sign({ cwd, env: {}, project: 'jane-site' });
});

describe('verify (folder)', () => {
  it('proves an untouched build', async () => {
    const r = await check();
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.total, 2);
    assert.equal(r.matched, 2);
    assert.equal(r.project, 'jane-site');
    assert.deepEqual(r.extra, []);
  });

  it('fails when one byte changes', async () => {
    writeFileSync(dist('index.html'), '<html!');
    const r = await check();
    assert.equal(r.ok, false);
    assert.deepEqual(r.problems, ['index.html: changed since signing']);
  });

  it('fails when a file is missing', async () => {
    rmSync(dist('index.html'));
    const r = await check();
    assert.equal(r.ok, false);
    assert.match(r.problems[0], /^index.html: missing/);
  });

  it('fails when the manifest is edited', async () => {
    const m = readManifest();
    m.project = 'thief';
    writeManifest(m);
    assert.match((await check()).reason, /signature does not match/);
  });

  it('fails with a different public key', async () => {
    const other = mkdtempSync(join(tmpdir(), 'ownermark-other-'));
    init({ dir: other, name: 'X', repo: 'x/y' });
    const r = await verify({ target: 'dist', cwd, key: join(other, 'ownermark-public.pem') });
    assert.equal(r.ok, false);
    assert.match(r.reason, /signed by a different key/);
  });

  it('fails when there is no manifest', async () => {
    rmSync(manifestPath());
    assert.match((await check()).reason, /no readable ownermark.json/);
  });

  it('fails on a malformed or newer-format manifest', async () => {
    writeFileSync(manifestPath(), '{"files": null}');
    assert.match((await check()).reason, /malformed/);
    resign({ ...readManifestFresh(), ownermark: 99 });
    assert.match((await check()).reason, /upgrade ownermark/);
  });

  it('rejects unsafe paths even when signed', async () => {
    writeFileSync(join(cwd, 'secret.txt'), 'outside');
    const m = readManifest();
    m.files['../secret.txt'] = 'x';
    resign(m);
    const r = await check();
    assert.equal(r.ok, false);
    assert.deepEqual(r.problems, ['../secret.txt: unsafe path']);
  });

  it('notes unsigned extra files without failing', async () => {
    writeFileSync(dist('extra.txt'), 'added later');
    const r = await check();
    assert.equal(r.ok, true);
    assert.deepEqual(r.extra, ['extra.txt']);
  });

  it('shows the claimed owner from the manifest', async () => {
    const r = await check();
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual(r.owner, { author: 'Jane', repo: 'https://github.com/jane/site', source: 'ownermark.json', keyMatches: true });
  });

  describe('without a manifest owner', () => {
    // Move OWNERMARK.md out of the project so sign leaves owner out of the manifest.
    const doc = () => readFileSync(join(cwd, 'OWNERMARK.md'), 'utf8');
    const signWithout = () => {
      rmSync(join(cwd, 'OWNERMARK.md'));
      sign({ cwd, env: {}, project: 'jane-site' });
    };

    it('has no owner when the build has no OWNERMARK.md', async () => {
      signWithout();
      assert.equal((await check()).owner, null);
    });

    it('falls back to a signed OWNERMARK.md in the build', async () => {
      writeFileSync(dist('OWNERMARK.md'), doc());
      signWithout();
      const r = await check();
      assert.equal(r.ok, true, r.reason);
      assert.deepEqual(r.owner, { author: 'Jane', repo: 'https://github.com/jane/site', source: 'OWNERMARK.md', keyMatches: true });
    });

    it('ignores an OWNERMARK.md added after signing', async () => {
      const text = doc();
      signWithout();
      writeFileSync(dist('OWNERMARK.md'), text);
      const r = await check();
      assert.equal(r.ok, true, r.reason);
      assert.equal(r.owner, null);
      assert.deepEqual(r.extra, ['OWNERMARK.md']);
    });

    it('flags an OWNERMARK.md naming a different key', async () => {
      writeFileSync(dist('OWNERMARK.md'), doc().replace(/`[0-9a-f]{64}`/, '`' + '0'.repeat(64) + '`'));
      signWithout();
      assert.equal((await check()).owner?.keyMatches, false);
    });
  });

  it('errors when the public key is missing', async () => {
    await assert.rejects(verify({ target: 'dist', cwd, key: 'nope.pem' }), /public key not found/);
    rmSync(join(cwd, 'ownermark-public.pem'));
    await assert.rejects(check(), /public key not found in dist/);
  });

  it('defaults to the key in the target folder over ./', async () => {
    writeFileSync(dist('ownermark-public.pem'), readFileSync(join(cwd, 'ownermark-public.pem')));
    rmSync(join(cwd, 'ownermark-public.pem'));
    const r = await check();
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.keyFromTarget, true);
  });

  it('falls back to ./ when the target has no key', async () => {
    assert.equal((await check()).keyFromTarget, false);
  });
});

function readManifestFresh() {
  sign({ cwd, env: {}, project: 'jane-site' });
  return readManifest();
}

describe('verify (url)', () => {
  let server: Server;
  let base: string;
  before(async () => {
    server = createServer((req, res) => {
      const rel = decodeURIComponent(new URL(req.url!, 'http://x').pathname);
      const path = rel.startsWith('/site/') ? join(cwd, 'dist', rel.slice(6)) : rel === '/key.pem' ? join(cwd, 'ownermark-public.pem') : '';
      if (path && existsSync(path)) res.end(readFileSync(path));
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });
  after(() => server.close());

  it('proves a live site, with the key fetched by URL', async () => {
    const r = await verify({ target: `${base}/site`, cwd, key: `${base}/key.pem` });
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.matched, 2);
  });

  it('fetches the key from the site by default', async () => {
    writeFileSync(dist('ownermark-public.pem'), readFileSync(join(cwd, 'ownermark-public.pem')));
    rmSync(join(cwd, 'ownermark-public.pem'));
    const r = await verify({ target: `${base}/site`, cwd });
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.keyFromTarget, true);
  });

  it('fails when the live site serves a changed file', async () => {
    writeFileSync(dist('assets', 'my app.js'), 'evil');
    const r = await verify({ target: `${base}/site/`, cwd });
    assert.equal(r.ok, false);
    assert.deepEqual(r.problems, ['assets/my app.js: changed since signing']);
  });

  it('fails when the site has no manifest', async () => {
    rmSync(manifestPath());
    const r = await verify({ target: `${base}/site/`, cwd });
    assert.match(r.reason, /no readable ownermark.json .*HTTP 404/);
  });
});
