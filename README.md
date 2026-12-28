<img src="assets/ownermark-logo-universal.svg" alt="Ownermark.dev" height="36">

### Prove the code is yours

Only you can sign it, with your private key. Anyone can verify it with your public key, even on a copy running elsewhere.

Other tools sign packages, containers or binaries. Ownermark solves a different problem: showing that the code and associated files of a website, web app or game someone else is serving is your build.

Ownermark hashes every file in your build, signs the list with an Ed25519 key only you hold,
and drops a small `ownermark.json` next to your files. Anyone can check it with you public key, either against a local folder or a live site.

No server, no account, no tracking, no dependencies.

> **Status:** early (0.x) - the manifest format and CLI may still change. See <https://ownermark.dev>

## Quick start

```bash
npx ownermark init                              # make a keypair
npx ownermark sign dist                         # after each build
npx ownermark verify https://example.com        # check a folder or live site
```

### 1. Init

Creates `ownermark-key.pem` (**secret** - never commit or publish), `ownermark-public.pem`
(publish this) and `OWNERMARK.md` (records whose key it is and how to prove it).

To use one identity across projects, reuse an existing key instead of making a new one:

```bash
npx ownermark init --key ../other-project/ownermark-key.pem
```

The key is copied in, and `Key created` is taken from the `OWNERMARK.md` beside it.

### 2. Sign

Hashes every file in the build folder (default `dist`) and writes a signed `ownermark.json`
into it. Run it after each build, e.g. `"postbuild": "ownermark sign dist"`.

The private key is read from `--key <path>`, then the `OWNERMARK_KEY` env var (PEM text, for
CI), then `./ownermark-key.pem`. With no key it warns and skips, so builds still pass for
anyone without it; `--strict` makes that an error. It refuses to sign a build that contains the
private key.

Files a web server won't serve are left out, so a live site can still verify: `.ht*`,
`web.config`, anything an `.htaccess` in the build denies with `Require all denied` or
`Deny from all`, plus OS/VCS junk (`.DS_Store`, `Thumbs.db`, `.git/`). To skip more, list
gitignore-style patterns in `.ownermarkignore` in the build folder (`!pattern` un-ignores a
default), or pass `--ignore <glob>`. With Vite, put `.ownermarkignore` in `public/`.

### 3. Verify

Checks the signature against your public key, then re-hashes every listed file. One changed
byte fails verification. Works on a local folder or a live site URL (files are downloaded and
re-hashed).

Verify also shows the claimed owner (author and repo). `sign` copies them from your project's
`OWNERMARK.md` into the signed manifest; for older manifests, verify falls back to a signed
`OWNERMARK.md` inside the build. An unsigned `OWNERMARK.md` is ignored.

```bash
npx ownermark verify dist
npx ownermark verify https://example.com --key https://you.dev/ownermark-public.pem
```

The public key comes from `--key <path|url>`, else `ownermark-public.pem` in the folder or URL
being verified, else `./ownermark-public.pem`. A key read from the target only shows the build is
self-consistent - compare its key id with one the owner publishes elsewhere. Exit code 0 =
proven, 1 = not proven; `--json` prints the full result. Files in a local folder that the
signature doesn't cover are noted but don't fail the check.

## What it proves

> This exact set of files was signed by the holder of the private key.

It proves **origin**, not exclusivity: a copier can delete `ownermark.json` (losing the proof),
but cannot forge a valid one or alter a file without verification failing. Tie the key to your
identity and a date - `init` writes an `OWNERMARK.md` explaining how.

## Requirements

The project uses TypeScript for type safety and Node.js 20+ for its internal crypto tools.

For maximum safety there are no other build or runtime dependencies.

## License

Code: [MIT](LICENSE). "Ownermark.dev" name and logo are trademarks and are not licensed under MIT.
Any hosted services at ownermark.dev are separate and governed by their own terms.
