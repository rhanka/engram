# fragrance@0.2.0

This domain release projects 55 admitted proposals from revision
`5d8b8295a0f3db12150e6ab160fdadcd9a1de7da2bf326176fc5befefa0c8e59`.
It retains the [0.1.0](../0.1.0/manifest.json) term IRIs and the original
`Fragrance` association signature.

- The [context](context.jsonld) maps the 38 original classes and all 639
  admitted vocabulary terms, including 13 additional classes.
- [Semantics](semantics.json) records the L1–L4 and shared class partitions,
  the admitted vocabulary, and the latest definitions, including the FR-P-0104
  amendment to `hasCulturalSubject`. It holds all 104 relation signatures,
  plus the attribute types, value sets, scales, and their values.
- The [native profile](profile.yaml) and [bundle](bundle.json) carry 51
  structural class rows and 86 relation rows with a single type at each
  endpoint. The 18 relation signatures with multiple possible endpoint
  types are available in the semantics and context. Native row schemas
  describe structural identifiers and relation endpoints. Vocabulary
  definitions retain the domain constraints governing their use.
- The [admission head](admission/head.json) holds four journal entries with
  signed approvals and receipts, along with 33 bibliographic source
  registrations. The final batch adds nine registrations under FR-P-0004,
  FR-P-0005, FR-P-0006, FR-P-0007, FR-P-0018 and FR-P-0034. The admitted
  corpus has zero entities and zero assertions.

The domain version is 0.2.0. The native profile uses the exact 0.1.0
version required by `engram.data-model/0.1.0` and has its own content and
bundle digests. The [manifest](manifest.json) binds the release artefacts
and the [public reviewer key list](admission/reviewers.json).

## Regenerate

From the repository root, use the existing esbuild dependency and Node.
The generator verifies the signed admission journal before writing the
release artefacts.

```sh
mkdir -p .tmp/tmpdir
export TMPDIR="$PWD/.tmp/tmpdir"
npx --no-install esbuild scripts/gen-fragrance-profile.ts --bundle --platform=node --format=esm --packages=external --outfile=.tmp/gen-fragrance-profile.mjs
node .tmp/gen-fragrance-profile.mjs
```
