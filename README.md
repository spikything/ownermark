<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/ownermark-icon-dark-bg.svg">
  <img src="assets/ownermark-icon-light-bg.svg" alt="Ownermark logo" width="96">
</picture>

# Ownermark™

Sign your builds with a key you hold. Prove they're yours.

Ownermark hashes every file in your build, signs the list with an Ed25519 key only you hold,
and drops a small `ownermark.json` next to your files. Anyone with your public key can check it
- against a local folder or a live site. No server, no account.

> **Status:** early (0.x) - the manifest format and CLI may still change. See <https://ownermark.dev>.

## Quick start

```bash
npx ownermark init                              # make a keypair
npx ownermark sign dist                         # after each build
npx ownermark verify https://example.com        # check a folder or live site
```

### 1. Init
Creates `ownermark-key.pem` (**secret** - never commit or publish), `ownermark-public.pem`
(publish this) and `OWNERMARK.md` (records whose key it is and how to prove it).

### 2. Sign
Hashes every file in the build folder (default `dist`) and writes a signed `ownermark.json`
into it. Run it after each build, e.g. `"postbuild": "ownermark sign dist"`.

The private key is read from `--key <path>`, then the `OWNERMARK_KEY` env var (PEM text, for
CI), then `./ownermark-key.pem`. With no key it warns and skips, so builds still pass for
anyone without it; `--strict` makes that an error. It refuses to sign a build that contains the
private key.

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

The public key comes from `--key <path|url>` (default `./ownermark-public.pem`). Exit code 0 =
proven, 1 = not proven; `--json` prints the full result. Files in a local folder that the
signature doesn't cover are noted but don't fail the check.

## What it proves

> This exact set of files was signed by the holder of the private key.

It proves **origin**, not exclusivity: a copier can delete `ownermark.json` (losing the proof),
but cannot forge a valid one or alter a file without verification failing. Tie the key to your
identity and a date - `init` writes an `OWNERMARK.md` explaining how.

## Requirements

Node.js 20+. No runtime dependencies.

## License

Code: [MIT](LICENSE). "Ownermark" name and logo are trademarks and are not licensed under MIT.
Hosted services at ownermark.dev are separate and governed by their own terms.
