import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { safe, safeJson } from '../src/ui.mjs';

// Every class of char that can drive a terminal or disguise text.
const NASTY = [
  '\x00',
  '\x1b', // ESC: starts escape sequences
  '\x07', // BEL: ends OSC sequences
  '\x9b', // C1 CSI (8-bit)
  '\x7f', // DEL
  '\r', // carriage return: overwrite line
  '\n', // newline: fake extra lines
  '\t',
  '‮', // right-to-left override
  '⁦', // left-to-right isolate
  '​', // zero-width space
  '‏', // right-to-left mark
  '﻿', // zero-width no-break space / BOM
  ' ', // line separator
  ' ', // paragraph separator
  '\u{e0041}', // tag char (invisible)
];
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

describe('safe', () => {
  it('removes every control, format and separator char', () => {
    for (const c of NASTY) assert.equal(safe(`a${c}b`), 'ab', JSON.stringify(c));
  });

  it('keeps ordinary text, including non-ASCII', () => {
    assert.equal(safe("Zoë O'Brien - 日本 - ✓ - https://x.dev/a?b=1"), "Zoë O'Brien - 日本 - ✓ - https://x.dev/a?b=1");
  });

  it('caps length', () => {
    assert.equal(safe('x'.repeat(1000)), 'x'.repeat(300) + '...');
    assert.equal(safe('abcdef', 3), 'abc...');
    assert.equal(safe('x'.repeat(1000), Infinity).length, 1000);
  });

  it('stringifies non-strings', () => {
    assert.equal(safe(42), '42');
    assert.equal(safe(undefined), 'undefined');
  });
});

describe('safeJson', () => {
  it('escapes unsafe chars yet parses back to the same value', () => {
    const value = { s: NASTY.join('|'), list: [NASTY.join('')], ok: true };
    const out = safeJson(value);
    assert.doesNotMatch(out.replace(/\n/g, ''), UNSAFE);
    assert.deepEqual(JSON.parse(out), value);
  });
});
