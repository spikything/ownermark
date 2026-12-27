# Releasing

1. Move `[Unreleased]` entries in `CHANGELOG.md` under a new `## [x.y.z] - YYYY-MM-DD` heading
   and update the compare links at the bottom.
2. Bump `version` in `package.json` (`npm version x.y.z --no-git-tag-version`).
3. Commit, then tag and push:
   ```bash
   git tag vx.y.z
   git push && git push --tags
   ```
4. The `Release` workflow checks the tag matches `package.json`, runs type-check and tests, then
   publishes to npm with provenance. If npm stages it, approve under npmjs.com -> Staged Packages.

## One-time setup (trusted publishing)

- npmjs.com -> `ownermark` -> Settings -> Trusted Publisher -> GitHub Actions:
  owner `spikything`, repo `ownermark`, workflow `release.yml`, environment `npm`.
- GitHub -> repo Settings -> Environments -> create `npm` (optionally require approval).
- Then npm -> package Settings -> Publishing access: require 2FA and disallow tokens, so only
  the workflow can publish.
