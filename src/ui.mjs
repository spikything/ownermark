// Logo colours (ownermark.dev), with 16-colour fallbacks.
const GREEN = { rgb: '60;203;138', basic: 32 };
const RED = { rgb: '255;107;107', basic: 31 };
const WHITE = { rgb: '255;255;255', basic: 97 };
const SHADES = ['░', '▒', '▓', '█', '▓', '▒'];
const FRAME_MS = 80;
// One full ░ -> █ -> ░ sweep, so fast local checks still show the animation.
const MIN_SCAN_MS = (SHADES.length + 1) * FRAME_MS;

// Control (C0, DEL, C1), invisible format (bidi overrides, zero-width) and line/paragraph
// separators: anything that could drive the terminal or disguise what is printed.
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const MAX_FIELD = 300;

/**
 * Untrusted text (e.g. from a verified site) made safe to print: unsafe chars removed, length capped.
 * @param {unknown} s
 * @param {number} [max]
 */
export function safe(s, max = MAX_FIELD) {
  const t = String(s).replace(UNSAFE, '');
  return t.length > max ? `${t.slice(0, max)}...` : t;
}

/**
 * JSON with unsafe chars as \uXXXX escapes, so it is safe to print yet parses to the same value.
 * @param {unknown} value
 */
export function safeJson(value) {
  // A raw \n is indentation: JSON.stringify already escapes newlines inside strings.
  return JSON.stringify(value, null, 2).replace(UNSAFE, (c) =>
    c === '\n' ? c : c.split('').map((u) => `\\u${u.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''),
  );
}

/**
 * Colour and animation only on a TTY that supports colour (honours NO_COLOR / FORCE_COLOR).
 * @param {NodeJS.WriteStream} stream
 */
const fancy = (stream) => !!stream.isTTY && stream.hasColors?.() === true;

/**
 * @param {NodeJS.WriteStream} stream
 * @param {{ rgb: string, basic: number }} colour
 * @param {string} s
 */
function paint(stream, colour, s) {
  if (!fancy(stream)) return s;
  const code = (stream.getColorDepth?.() ?? 4) >= 24 ? `38;2;${colour.rgb}` : colour.basic;
  return `\x1b[${code}m${s}\x1b[39m`;
}

/**
 * The logo mark: white braces around a coloured symbol, e.g. {✓}.
 * @param {NodeJS.WriteStream} stream
 * @param {string} symbol
 * @param {{ rgb: string, basic: number }} colour
 */
const mark = (stream, symbol, colour) => paint(stream, WHITE, '{') + paint(stream, colour, symbol) + paint(stream, WHITE, '}');

/**
 * Legacy Windows console fonts (conhost: plain cmd / PowerShell on Win10) lack ✓ and ✗.
 * Same allowlist as sindresorhus/is-unicode-supported.
 */
function unicodeSupported() {
  if (process.platform !== 'win32') return process.env.TERM !== 'linux';
  const { env } = process;
  return !!env.WT_SESSION || !!env.TERMINUS_SUBLIME || !!env.CI || env.ConEmuTask === '{cmd::Cmder}'
    || env.TERM_PROGRAM === 'vscode' || env.TERM_PROGRAM === 'Terminus-Sublime'
    || env.TERM === 'xterm-256color' || env.TERM === 'alacritty' || env.TERMINAL_EMULATOR === 'JetBrains-JediTerm';
}
const UNICODE = unicodeSupported();

/** Prefix for detail lines under a result. */
export const BULLET = '  •';

/** @param {NodeJS.WriteStream} stream */
export const tick = (stream) => mark(stream, UNICODE ? '✓' : '√', GREEN);

/** @param {NodeJS.WriteStream} stream */
export const cross = (stream) => mark(stream, UNICODE ? '✗' : '×', RED);

/**
 * Animate `{░} SCANNING...` in place until the returned stop() is awaited. No-op off a TTY.
 * @param {NodeJS.WriteStream} stream
 * @param {string} [label]
 * @returns {() => Promise<void>}
 */
export function scanning(stream, label = 'SCANNING...') {
  if (!fancy(stream)) return async () => {};
  let i = 0;
  const draw = () => stream.write(`\r${mark(stream, SHADES[i++ % SHADES.length], GREEN)} ${label}`);
  const started = Date.now();
  draw();
  const timer = setInterval(draw, FRAME_MS);
  return async () => {
    const left = MIN_SCAN_MS - (Date.now() - started);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
    clearInterval(timer);
    stream.write('\r\x1b[2K');
  };
}
