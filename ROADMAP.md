# Roadmap

Planned work for the `ownermark` CLI. Items move to [CHANGELOG.md](CHANGELOG.md) when released.

## Next

- [ ] **Publish from CI with provenance** - release workflow on version tags running
  `npm publish --provenance`. Shows "built and signed by GitHub Actions" on npm; no local 2FA.
- [ ] **Dogfood** - sign our own release files with `ownermark sign`, commit
  `ownermark-public.pem` and `OWNERMARK.md`. Proves the CLI is ours and gives the site a real
  example.

## Docs

- [ ] README: note on `min-release-age` (installs fail until a release is that many days old).
- [ ] README: how to store `OWNERMARK_KEY` as a CI secret (GitHub Actions example).
- [ ] README: badges (npm version, licence, CI).
- [ ] `docs/manifest.md` - spec for `ownermark.json`: fields, format versioning, canonical
  signed bytes, path rules. Keeps other tools and the website demo compatible.

## Features

- [ ] `ownermark challenge` / `prove` - sign and check a nonce, replacing the `node -e`
  one-liners in `OWNERMARK.md`.
- [ ] Config in `package.json` (`"ownermark": { "dir", "key", "project" }`).
- [ ] Ignore list for `sign` (e.g. `.DS_Store`, `*.map`), via config or `--ignore`.
- [ ] GitHub Action (`@ownermark/action`) to sign builds and verify deployments.

## Housekeeping

- [ ] Grant the `ownermark` npm org access to the package:
  `npm access grant read-write ownermark:developers ownermark`.
- [ ] Keep the ownermark.dev examples in sync with real CLI output and file names.
