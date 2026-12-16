// EM-M1b2 (L11b fix r1) R54-2.6 source-pass attestation: one record per manifest block, equal to
// the block it attests, admitted only when its recomputed digest is listed by the custodian
// attestation. The block type and its parser are the merged L11a2 ones (./dataset-sourcepass.js);
// only this R54-2.6 wrapper is L11b's. The flags are stored as the literal `true` the tenant
// attests: engram verifies their presence and equality, never that the pass ran that way.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { need } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
import { closedOpt, fail } from "./dataset-provenance-closed.js";
import { parseSourcePassBlock, sourcePassBlockDigestOf } from "./dataset-sourcepass.js";
import type { SourcePassBlock } from "./dataset-sourcepass.js";
import type { Sha256Hex } from "./judge-types.js";

export interface SourcePassAttestation {
  readonly block: SourcePassBlock;
  readonly countedBeforeArbitration: true;
  readonly singleArbiterExecuted: true;
  readonly listFixedBeforeReplay?: true;
}

const ATTESTATION_REQUIRED: readonly string[] = ["block", "countedBeforeArbitration", "singleArbiterExecuted"];
const ATTESTATION_OPTIONAL: readonly string[] = ["listFixedBeforeReplay"];

export function parseAttestation(value: unknown): SourcePassAttestation {
  const attestation = closedOpt(value, ATTESTATION_REQUIRED, ATTESTATION_OPTIONAL, "source pass attestation");
  need(attestation.countedBeforeArbitration === true, "source_pass",
    "source pass attestation countedBeforeArbitration must be literally true");
  need(attestation.singleArbiterExecuted === true, "source_pass",
    "source pass attestation singleArbiterExecuted must be literally true");
  const block = parseSourcePassBlock(attestation.block);
  const hasFixed = Object.hasOwn(attestation, "listFixedBeforeReplay");
  if (hasFixed) {
    need(attestation.listFixedBeforeReplay === true, "source_pass",
      "source pass attestation listFixedBeforeReplay must be literally true");
  }
  if ((block.replay !== undefined) !== hasFixed) {
    fail("SOURCE_PASS_ATTESTATION",
      "listFixedBeforeReplay is required on a replay block attestation and refused on any other");
  }
  const base = { block, countedBeforeArbitration: true as const, singleArbiterExecuted: true as const };
  return hasFixed ? Object.freeze({ ...base, listFixedBeforeReplay: true as const }) : Object.freeze(base);
}

export function sourcePassAttestationDigestOf(attestation: SourcePassAttestation): Sha256Hex {
  return digestOfPreimage({
    kind: "engram.eval.dataset.source-pass-attestation/v1",
    blockDigest: sourcePassBlockDigestOf(attestation.block),
    countedBeforeArbitration: attestation.countedBeforeArbitration,
    singleArbiterExecuted: attestation.singleArbiterExecuted,
    listFixedBeforeReplay: attestation.listFixedBeforeReplay ?? null,
  } as unknown as Rec) as Sha256Hex;
}
