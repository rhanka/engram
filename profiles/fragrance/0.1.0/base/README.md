# Initial fragrance@0.1.0 proposal base

Use the `baseRevision` in [manifest.json](manifest.json) in the proposal envelope. It is the lowercase hexadecimal SHA-256 digest of the RFC 8785 canonical JSON of [base-revision.json](base-revision.json). The snapshot's `policyDigest` is computed the same way over [policy.json](policy.json).

The frozen F01 profile bundle supplies the native vocabulary. [semantics.json](../semantics.json) assigns the partition of each native node type, and each node type has `termKind: class`. The snapshot keys its English definitions by those native term IDs. Its `vocabulary` array lists additional declarations and is empty at this revision. The corpus contains zero entities and zero assertions.

```sh
engram fragrance-definition-digest Substance --base-snapshot profiles/fragrance/0.1.0/base/base-revision.json
engram fragrance-proposals proposals --base-snapshot profiles/fragrance/0.1.0/base/base-revision.json
```

Use the first command's output as `previousDefinitionDigest` when amending that term. The preimage is the published definition as an RFC 8785 JSON string, including JSON quotes and escaping. The second command also accepts `--base-revision` to verify a separately trusted snapshot pin.

The checker validates the [closed proposal schema](../schemas/proposal.schema.json) and performs structural checks. Policy entries marked `structuralCheck: false` require the admission workflow. Mixed categories or graph targets produce a checker note and require separate admission batches.
