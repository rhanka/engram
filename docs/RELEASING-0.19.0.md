# Release 0.19.0 bootstrap (historical)

First release of the NEW package `@sentropic/engram@0.19.0`. The normal
tag-driven flow (`.github/workflows/typescript-ci.yml`: `release-guard` →
`publish` → `post-publish-check` on a `v*` tag) cannot do this release on its
own, because npm trusted publishing (OIDC) requires a trusted publisher
configured on an EXISTING npm package. `@sentropic/engram` does not exist on
npm yet, so there is nothing to attach the publisher to. Do the steps below in
order. No push, no publish, and no tag have been done from the release branch.

## (a) First publish of `@sentropic/engram@0.19.0` (manual)

From a clean checkout of merged `main`, with the owner's npm account (2FA):

```bash
npm ci && npm run build && npm publish --access public
```

This must be manual: the `publish` job's `npm publish` authenticates via OIDC
trusted publishing, which has no publisher to assume for a package that does
not exist yet. Verify with `npm view @sentropic/engram@0.19.0 version`.

## (b) Configure npm trusted publishers (on npmjs.com)

- `@sentropic/engram`: add a trusted publisher — repository `rhanka/engram`,
  workflow `typescript-ci.yml`. This enables tag-driven publishes from 0.19.1 on.

## (c) Tag `v0.19.0` — skip the tag-triggered publish for this release

Recommendation: do NOT push tag `v0.19.0` (or push it only to mark the commit,
accepting a red `publish` job). What a `v0.19.0` tag push would do, job by job:

- `test`, `golden-webgl`, `smoke-test`, `direct-llm-uat` (gated): run as usual.
- `release-guard` (needs `test` + `smoke-test`, tag only): PASSES — the tag
  would be on merged `main` and `package.json` says `0.19.0`, matching the tag.
- `publish` (needs `release-guard`, tag only): runs `npm ci`,
  `npm run build`, then `npm publish` for `@sentropic/engram@0.19.0` — which
  step (a) already published. npm rejects republishing an existing version, so
  this job FAILS (version already exists).
- `post-publish-check` (needs `publish`, tag only): SKIPPED, because `publish`
  failed.

The repository resumed tag-driven publishing with 0.19.1.
