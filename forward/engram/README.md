# @sentropic/engram → Engram (`@sentropic/engram`)

> Deprecated: `engram` has become **Engram** (`@sentropic/engram`) — a different product (agent memory substrate), not a rename-in-place. This package is a forwarding shim: it installs and re-exports Engram so existing `engram` installs keep working. Migrate: `npm i @sentropic/engram`, use bin `engram`, `ENGRAM_*`, `.engram/`. Heritage note: Engram descends from `engram`; no further releases occur under this name.

```bash
npm install -g @sentropic/engram
```

- `require('@sentropic/engram')` re-exports `@sentropic/engram` (API unchanged).
- The `engram` CLI bin re-runs `@sentropic/engram`'s CLI with the same arguments, printing a one-line stderr deprecation notice (silenced by `ENGRAM_QUIET_DEPRECATION=1`).

The CLI is now `engram`. Please migrate to `@sentropic/engram`.

## Publishing this shim (maintainers)

This shim is published separately from the main package and only needs a fresh publish when the pinned `@sentropic/engram` version changes:

```bash
cd forward/engram
npm publish --access public   # publishes @sentropic/engram@<version> as a shim
npm deprecate @sentropic/engram@"<=0.19.0" "engram has become Engram (@sentropic/engram) — a different product (agent memory substrate), not a rename-in-place. This package is a forwarding shim: install @sentropic/engram and use bin engram, ENGRAM_*, .engram/ instead."
```

Deprecation is applied with `npm deprecate` after publishing — never via a
`"deprecated"` key in `package.json` (npm ignores that key).

The old npm name is deprecated, never unpublished: existing installs keep resolving.
