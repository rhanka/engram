// EM-M1b2 (L11b) R54 source-pass record digests: each block and attestation is digested
// over a kind-tagged canonical preimage so equality, prefix and custodian-listing checks
// recompute from received bytes instead of trusting object identity.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import type { Rec } from "./dataset-closed.js";
import type { SourcePassAttestation, SourcePassBlock } from "./dataset-provenance-sourcepass-parse.js";
import type { Sha256Hex } from "./judge-types.js";

export function sourcePassBlockDigestOf(block: SourcePassBlock): Sha256Hex {
  const preimage: Rec = {
    kind: "engram.eval.dataset.source-pass-block/v1",
    arbitration: block.arbitration,
    passItemsDigest: block.passItemsDigest,
    disagreementItemsDigest: block.disagreementItemsDigest,
    sourcePassManifestDigest: block.sourcePassManifestDigest,
  };
  if (block.replay !== undefined) {
    preimage.replay = block.replay;
  }
  return digestOfPreimage(preimage) as Sha256Hex;
}

export function sourcePassAttestationDigestOf(attestation: SourcePassAttestation): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.source-pass-attestation/v1",
    blockDigest: sourcePassBlockDigestOf(attestation.block),
    countedBeforeArbitration: attestation.countedBeforeArbitration,
    singleArbiterExecuted: attestation.singleArbiterExecuted,
    listFixedBeforeReplay: attestation.listFixedBeforeReplay ?? null,
  }) as Sha256Hex;
}
