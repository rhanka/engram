# @sentropic/graphify → Engram (`@sentropic/engram`)

> Deprecated compatibility package. It installs and re-exports Engram for existing integrations. Install @sentropic/engram and use the engram CLI for new integrations.

```bash
npm install -g @sentropic/engram
```

- `require('@sentropic/graphify')` re-exports `@sentropic/engram` (API unchanged).
- The `graphify` CLI bin re-runs `@sentropic/engram`'s CLI with the same arguments, printing a one-line stderr deprecation notice (silenced by `ENGRAM_QUIET_DEPRECATION=1`).

The CLI is now `engram`. Please migrate to `@sentropic/engram`.

## Publishing this shim (maintainers)

This shim is published separately from the main package and only needs a fresh publish when the pinned `@sentropic/engram` version changes:

```bash
cd forward/graphify
npm publish --access public   # publishes @sentropic/graphify@<version> as a shim
npm deprecate @sentropic/graphify@"<=0.19.2" "Deprecated compatibility package. Install @sentropic/engram and use the engram CLI."
```

Deprecation is applied with `npm deprecate` after publishing — never via a
`"deprecated"` key in `package.json` (npm ignores that key).

The old npm name is deprecated, never unpublished: existing installs keep resolving.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
