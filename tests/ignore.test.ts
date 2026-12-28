import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { globRule, htaccessRules, ignoreFilter } from '../src/ignore.mjs';

const matches = (pattern: string, p: string) => globRule(pattern)!.test(p);
const denied = (text: string, p: string, dir = '') => htaccessRules(text, dir).some((r) => r.test(p));

describe('globRule', () => {
  it('matches a bare name at any depth, a slashed one from the root', () => {
    assert.ok(matches('*.map', 'a.js.map'));
    assert.ok(matches('*.map', 'assets/a.js.map'));
    assert.ok(!matches('*.map', 'a.js'));
    assert.ok(matches('/notes.txt', 'notes.txt'));
    assert.ok(!matches('/notes.txt', 'sub/notes.txt'));
    assert.ok(matches('assets/*.png', 'assets/x.png'));
    assert.ok(!matches('assets/*.png', 'assets/deep/x.png'));
    assert.ok(matches('assets/**/*.png', 'assets/deep/x.png'));
  });

  it('matches a folder and its contents', () => {
    assert.ok(matches('drafts/', 'drafts/a.txt'));
    assert.ok(matches('drafts/', 'x/drafts/b/c.txt'));
    assert.ok(!matches('drafts/', 'drafts'));
    assert.ok(matches('drafts', 'drafts/a.txt'));
  });

  it('skips blanks and comments, flags negation', () => {
    assert.equal(globRule(''), null);
    assert.equal(globRule('  # note'), null);
    assert.equal(globRule('!a.txt')!.negate, true);
  });

  it('treats regex characters literally', () => {
    assert.ok(matches('a+b(1).txt', 'a+b(1).txt'));
    assert.ok(!matches('a.txt', 'abtxt'));
  });
});

describe('htaccessRules', () => {
  it('reads denied <Files> and <FilesMatch> blocks', () => {
    const text = `<Files ".ftp-deploy-sync-state.json">\n  Require all denied\n</Files>\n<FilesMatch "\\.(bak|log)$">\n  Order allow,deny\n  Deny from all\n</FilesMatch>`;
    assert.ok(denied(text, '.ftp-deploy-sync-state.json'));
    assert.ok(denied(text, 'sub/.ftp-deploy-sync-state.json'));
    assert.ok(denied(text, 'x.bak'));
    assert.ok(denied(text, 'logs/x.log'));
    assert.ok(!denied(text, 'index.html'));
  });

  it('handles <Files ~ regex> and wildcards', () => {
    assert.ok(denied('<Files ~ "^secret">\nRequire all denied\n</Files>', 'secret.txt'));
    assert.ok(denied('<Files *.ini>\nRequire all denied\n</Files>', 'a.ini'));
    assert.ok(!denied('<Files *.ini>\nRequire all denied\n</Files>', 'a.ini.txt'));
  });

  it('denies the whole folder for a top-level deny, even inside <IfModule>', () => {
    assert.ok(denied('<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>', 'priv/a.txt', 'priv/'));
    assert.ok(!denied('Require all denied', 'a.txt', 'priv/'));
  });

  it('ignores allowed blocks, conditional denies and rewrites', () => {
    assert.ok(!denied('<Files "a.txt">\nRequire all granted\n</Files>', 'a.txt'));
    assert.ok(!denied('<If "%{HTTP_HOST} == \'x\'">\nRequire all denied\n</If>', 'a.txt'));
    assert.ok(!denied('RewriteEngine On\nRewriteRule \\.(png)$ - [F,NC]', 'a.png'));
    assert.ok(!denied('<RequireAny>\nRequire all denied\nRequire ip 1.2.3.4\n</RequireAny>', 'a.txt'));
  });

  it('skips an invalid regex', () => {
    assert.deepEqual(htaccessRules('<FilesMatch "(">\nRequire all denied\n</FilesMatch>', ''), []);
  });
});

describe('ignoreFilter', () => {
  const build = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'ownermark-ignore-'));
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), text);
    }
    return { root, paths: Object.keys(files) };
  };

  it('applies defaults, .htaccess, .ownermarkignore then extra, last match winning', () => {
    const { root, paths } = build({
      '.htaccess': '<Files "state.json">\nRequire all denied\n</Files>',
      'sub/.htaccess': 'Deny from all',
      '.ownermarkignore': '# drafts\n*.map\n!keep.map\n',
      'state.json': '',
      'sub/a.txt': '',
      'a.js.map': '',
      'keep.map': '',
      '.DS_Store': '',
      '.git/HEAD': '',
      'index.html': '',
      'extra.txt': '',
    });
    const isIgnored = ignoreFilter(root, paths, ['extra.txt']);
    assert.deepEqual(paths.filter((p) => !isIgnored(p)).sort(), ['index.html', 'keep.map']);
  });

  it('lets .ownermarkignore un-ignore a default', () => {
    const { root, paths } = build({ '.htaccess': '', '.ownermarkignore': '!.htaccess' });
    assert.equal(ignoreFilter(root, paths)('.htaccess'), false);
  });
});
