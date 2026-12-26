# Initial fragrance@0.1.0 proposal base

Use the `baseRevision` in [manifest.json](manifest.json) in the proposal envelope. It is the lowercase hexadecimal SHA-256 digest of the RFC 8785 canonical JSON of [base-revision.json](base-revision.json). The snapshot's `policyDigest` is computed the same way over [policy.json](policy.json).

The frozen F01 profile bundle supplies the native vocabulary. [semantics.json](../semantics.json) assigns the partition of each native node type, and each node type has `termKind: class`. The snapshot keys its English definitions by those native term IDs. Its `vocabulary` array lists additional declarations and is empty at this revision. The corpus contains zero entities and zero assertions.

```sh
engram fragrance-definition-digest Substance --base-snapshot profiles/fragrance/0.1.0/base/base-revision.json
engram fragrance-proposals proposals --base-snapshot profiles/fragrance/0.1.0/base/base-revision.json
```

Use the first command's output as `previousDefinitionDigest` when amending that term. The preimage is the published definition as an RFC 8785 JSON string, including JSON quotes and escaping. The second command also accepts `--base-revision` to verify a separately trusted snapshot pin.

The checker validates the [closed proposal schema](../schemas/proposal.schema.json) and performs structural checks. Policy entries marked `structuralCheck: false` require the admission workflow. Mixed categories or graph targets produce a checker note and require separate admission batches.

## Sign and admit a batch

1. Create the reviewer's Ed25519 key outside the checkout. Keep the PEM private. For a new single-reviewer trust list, write the reviewer's public key as base64 SPKI DER. For an existing list, use the operator-provided file.

   ```sh
   reviewer_id=reviewer
   key="$HOME/.config/engram/fragrance-reviewer.pem"
   trust=reviewers.json
   (umask 077 && set -C && mkdir -p "$(dirname "$key")" && openssl genpkey -algorithm ed25519 > "$key")
   public_key=$(openssl pkey -in "$key" -pubout -outform DER | openssl base64 -A)
   (set -C && node -e 'console.log(JSON.stringify({[process.argv[1]]: process.argv[2]}, null, 2))' "$reviewer_id" "$public_key" > "$trust")
   ```

2. Set the current head and list the proposal files in dependency order. Run without attestations to preview the base, candidate digest, operations, and any refusal.

   ```sh
   head=heads/fragrance/proposals/head.json
   set -- proposals/FR-P-9000.proposal.yaml
   engram fragrance-proposal-sign --head "$head" --reviewer-id "$reviewer_id" --key "$key" --out approvals.json --trusted-reviewers "$trust" "$@"
   ```

   Review the proposals and confirm each attestation. Copy the `Candidate digest` from that dry run into `candidate` and sign with all three attestation flags. Signing requires the digest to match the candidate rebuilt from the current inputs. If it differs, run a new dry run and review the candidate again. The signature grants no rights over sources.

   ```sh
   candidate='REPLACE_WITH_REVIEWED_CANDIDATE_DIGEST'
   engram fragrance-proposal-sign --head "$head" --reviewer-id "$reviewer_id" --key "$key" --out approvals.json --trusted-reviewers "$trust" \
     --expect-candidate "$candidate" --attest-clean-room --attest-public-evidence --attest-privacy "$@"
   ```

3. Admit with the same trust list and proposal order. If signing without `--trusted-reviewers`, use the single-reviewer list from step 1 for admission.

   ```sh
   engram fragrance-proposal-admit --head "$head" --trusted-reviewers "$trust" --decisions approvals.json "$@"
   ```
