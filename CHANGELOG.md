# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-28

### Added

- `sign` skips files a web server won't serve, so live verify no longer fails on them: `.ht*`,
  `web.config`, and files or folders an `.htaccess` in the build denies (`Require all denied`,
  `Deny from all`). Also skips `.DS_Store`, `Thumbs.db`, `desktop.ini`, `.git/`, `.svn/`, `.hg/`.
- `.ownermarkignore` in the build folder and `sign --ignore <glob>` skip more files
  (gitignore-style; `!pattern` un-ignores).

## [0.4.0] - 2026-12-28

### Added

- `init --key <path>` reuses an existing private key (e.g. from another project) instead of
  making a new one. `Key created` comes from the `OWNERMARK.md` beside that key when it names the
  same key. Running it with the key already in place no longer needs `--force`.

## [0.3.1] - 2026-12-28

### Fixed

- `{✓}` / `{✗}` showed as a missing-glyph box in plain cmd and PowerShell on Windows 10. Terminals
  without Unicode support now get `{√}` / `{×}`.

### Changed

- `verify` detail lines start with a capital letter and a `•` bullet.

## [0.3.0] - 2026-12-28

### Changed

- `verify` without `--key` now reads `ownermark-public.pem` from the folder or URL being
  verified first, then falls back to `./ownermark-public.pem`. A key taken from the target is
  flagged (`keyFromTarget` in `--json`).

## [0.2.0] - 2026-12-28

### Added
- `verify` shows an animated `{░▒▓█} SCANNING...` indicator while it checks.
- `sign` adds the author and repo from `OWNERMARK.md` to the manifest as a signed `owner` field
  (skipped, with a warning, if the doc names a different key).
- `verify` shows `owner (claimed): <author> - <repo>` from the manifest, or else from a signed,
  unchanged `OWNERMARK.md` in the build (warning if it names a different key). `--json` adds
  `owner`.
- Terminal output uses the logo mark: white braces around a green `{✓}` or red `{✗}` (`init`,
  `sign`, `verify`). Plain text when piped, with `--json`, or with `NO_COLOR`.
- Logo in the README, with light and dark theme variants.

### Changed
- CI also runs type-check and tests on Node 26 (Linux).
- `@types/node` pinned to `^20`, so type-check flags APIs newer than the minimum supported Node.

### Security
- `verify` cleans text a site supplies (project, owner, date, file names, error messages) before
  printing: control characters, bidi overrides, zero-width characters and line separators are
  removed and each field is length-capped, so a hostile manifest can't inject terminal escape
  codes, forge output lines or disguise names. `--json` escapes the same characters as `\uXXXX`.

## [0.1.1] - 2026-12-27

### Added
- CI on GitHub Actions: type-check and tests on Node 22 and 24 (Linux) and Node 24 (Windows),
  plus a packed-CLI smoke test on Node 20.
- `npm run typecheck` (`tsc`, TypeScript as a devDependency).
- Release workflow: pushing a `v*` tag type-checks, tests and stages an npm release via trusted
  publishing with provenance; it goes live after 2FA approval on npm. Steps in `RELEASING.md`.

### Fixed
- `init` writes `OWNERMARK.md` with LF line endings even from a CRLF (Windows) checkout;
  `.gitattributes` forces LF in the repo.

## [0.1.0] - 2026-12-27

### Added
- Core signing library (`src/lib.mjs`): sha256 file hashing, canonical manifest bytes,
  Ed25519 sign/verify.
- Test suite using Node's built-in test runner (`npm test`), tests in TypeScript.
- CLI entry point `ownermark` with `--help` and `--version`.
- `ownermark init`: creates the Ed25519 keypair, writes `OWNERMARK.md` (author, repo, key
  fingerprint, how to prove ownership) and adds the private key to `.gitignore`. Author and
  repo come from `--name`/`--repo`, then `package.json`, then git. Refuses to replace keys
  without `--force`.
- `ownermark sign [dir]`: hashes every file in the build folder (default `dist`) and writes a
  signed `ownermark.json` (format version, project, build time, key ID, file hashes). Key from
  `--key`, `OWNERMARK_KEY` env, or `./ownermark-key.pem`; skips with a warning when no key is
  found unless `--strict`. Refuses to sign a build containing the private key.
- `ownermark verify <dir|url>`: checks the signature and key ID against a public key
  (`--key <path|url>`, default `./ownermark-public.pem`), then re-hashes every listed file,
  locally or by downloading from a live site. Exit 0 = proven, 1 = not proven; `--json` for
  machine-readable output. Rejects unsafe paths and manifests from a newer format; notes
  unsigned extra files in local folders.
- JSDoc types on `src/*.mjs` and `tsconfig.json` (`checkJs`, strict) for type-checking
  without a build step.
- File naming: manifest `ownermark.json`, keys `ownermark-key.pem` (secret) and
  `ownermark-public.pem`.

## [0.0.1] - 2026-12-26

### Added
- Placeholder release reserving the `ownermark` name on npm.
- MIT licence, README, package manifest.

### Notes
- 0.0.1 is an empty placeholder; 0.1.0 is the first working release (requires Node 20+).

[Unreleased]: https://github.com/spikything/ownermark/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/spikything/ownermark/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/spikything/ownermark/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/spikything/ownermark/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/spikything/ownermark/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/spikything/ownermark/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/spikything/ownermark/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/spikything/ownermark/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/spikything/ownermark/releases/tag/v0.0.1
