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
   stages the release on npm (with provenance).
5. Approve it with 2FA: npmjs.com -> Staged Packages (or `npm stage approve <stage-id>`).
   Nothing is live until then.

## One-time setup (trusted publishing)

- npmjs.com -> `ownermark` -> Settings -> Trusted Publisher -> GitHub Actions:
  owner `spikything`, repo `ownermark`, workflow `release.yml`, environment `npm`.
  Leave "Allow npm publish" and "Allow npm dist-tag" unchecked: CI can only stage.
- GitHub -> repo Settings -> Environments -> create `npm`.
- npm -> package Settings -> Publishing access: require 2FA and disallow tokens.
