# engram → moved to `@sentropic/engram`

This package is **deprecated**. It is a thin forwarding shim that depends on and re-exports [`@sentropic/engram`](https://www.npmjs.com/package/@sentropic/engram).

```bash
npm install -g @sentropic/engram
```

- `require('engram')` re-exports `@sentropic/engram` (API unchanged).
- The `engram` CLI bin re-runs `@sentropic/engram`'s CLI with the same arguments.

The CLI and skill command are unchanged — still `engram`. Please migrate to `@sentropic/engram`.

## Publishing this shim (maintainers)

This shim is published separately from the main package and only needs a fresh publish when the pinned `@sentropic/engram` version changes:

```bash
cd forward/engram-second-alias
npm publish            # publishes engram@<version>
npm deprecate engram "moved to @sentropic/engram"
```

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
