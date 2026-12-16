// Shared L11b fixtures (NOTE D-L11b §0): one pod that binds the evidence to the manifest digest
// alone. `bound` recomputes the custodian attestation from the manifest's own frame, commitments,
// ledger and check, then reseals the manifest over that digest, so each test varies exactly one
// record and no record ever carries its own expected digest. Helper module, not a test file.
import { digest, fixture, seal } from "./eval-dataset-fixture.js";
import { fieldRows, fieldSupportOf } from "./eval-dataset-provenance-fields-fixture.js";
import { itemIdsDigestOf } from "../src/eval/dataset.js";
import { SR1_RULE } from "../src/eval/field-support.js";
import { cardDigestOf } from "../src/eval/task-card-card-types.js";
import type { TaskCard } from "../src/eval/task-card-card-types.js";
import {
  custodianAttestationDigestOf, exposureLedgerDigestOf, frameDefinitionDigestOf,
  sourcePassAttestationDigestOf, splitCommitmentsDigestOf, splitProvenanceCheckDigestOf,
} from "../src/eval/dataset-provenance.js";

export type Rec = Record<string, unknown>;

export const frozenAt = "2026-02-01T00:00:00.000Z";
export const cleanCheck: Rec = {
  digestMismatches: 0, duplicateIds: 0, cardinalityMismatches: 0, crossPartitionIds: 0, exposedOutsideDev: 0,
  listLengths: { dev: 3, "eval-open": 1, "eval-sealed": 1, test: 1 }, passed: true,
};
export const cleanLedger: readonly Rec[] = [{ itemId: "a1", exposedAt: "2026-01-01T00:00:00.000Z" }];

export function refusalCode(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
  return "no-refusal";
}

export function makeCard(over: Rec = {}): TaskCard {
  const base: Rec = {
    schema: "engram.eval.task-card/v1",
    cardVersion: "4.0.0",
    predecessorCardDigest: null,
    classes: [
      { id: "fundraising", fields: [
        { field: "buyer", requiredWhenCited: true },
        { field: "round", requiredWhenCited: true },
        { field: "note", requiredWhenCited: false },
      ] },
      { id: "acquisition", fields: [{ field: "buyer", requiredWhenCited: true }] },
    ],
    metrics: { accessoryFieldPolicy: { fieldSufficiencyRule: SR1_RULE } },
  };
  return Object.assign(base, over) as unknown as TaskCard;
}

export function manifestFor(card: TaskCard, over: Rec = {}): Rec {
  const rows = fieldRows();
  return seal(Object.assign({ ...fixture(), cardDigest: cardDigestOf(card), devFrozenAt: frozenAt,
    custodianAttestationDigest: digest("e"), fieldSupport: fieldSupportOf(rows) }, over));
}

export interface BoundOver {
  readonly ledger?: readonly Rec[];
  readonly check?: Rec;
  readonly rows?: readonly Rec[];
  readonly manifestOver?: Rec;
  readonly evidenceOver?: Rec;
  readonly attestationOver?: Rec;
}
export interface Bound {
  readonly manifest: Rec;
  readonly evidence: Rec;
  readonly attestation: Rec;
}

export function bound(manifest: Rec, over: BoundOver = {}): Bound {
  const ledger = over.ledger ?? cleanLedger;
  const check = over.check ?? cleanCheck;
  const rows = over.rows ?? fieldRows();
  const attestation: Rec = Object.assign({
    frameDefinitionDigest: frameDefinitionDigestOf(manifest.frame as never),
    exposureLedgerDigest: exposureLedgerDigestOf(ledger as never),
    splitCommitmentsDigest: splitCommitmentsDigestOf(manifest.splitCommitments as never,
      manifest.auditSampleSeedCommitment as never),
    splitProvenanceCheckDigest: splitProvenanceCheckDigestOf(check as never),
    sourcePassAttestationDigests: [],
  }, over.attestationOver);
  const sealed = seal(Object.assign({ ...manifest },
    { custodianAttestationDigest: custodianAttestationDigestOf(attestation as never) }, over.manifestOver));
  const evidence: Rec = Object.assign({ custodianAttestation: attestation, historicalExposureLedger: ledger,
    splitProvenanceCheck: check, sourcePasses: [], fieldSupportRows: rows }, over.evidenceOver);
  for (const optional of ["fieldSupportRows", "predecessorManifest"]) {
    if (evidence[optional] === null) {
      Reflect.deleteProperty(evidence, optional);
    }
  }
  return { manifest: sealed, evidence, attestation };
}

export function arbitration(total: number): Rec {
  return { arbiterIdentity: { model: "arbiter-model", modelVersion: "2", effort: "max" }, disagreementTotal: total };
}

export function passBlock(items: readonly string[], disagreements: readonly string[], over: Rec = {}): Rec {
  return Object.assign({
    arbitration: arbitration(disagreements.length),
    passItemsDigest: itemIdsDigestOf(items),
    disagreementItemsDigest: itemIdsDigestOf(disagreements),
    sourcePassManifestDigest: digest("7"),
  }, over);
}

export function passAttestation(block: Rec, over: Rec = {},
  options: { readonly omitListFixedBeforeReplay?: boolean } = {}): Rec {
  const base: Rec = { block, countedBeforeArbitration: true, singleArbiterExecuted: true };
  if ((block as { replay?: unknown }).replay !== undefined && options.omitListFixedBeforeReplay !== true) {
    base.listFixedBeforeReplay = true;
  }
  return Object.assign(base, over);
}

export function passRow(block: Rec, items: readonly string[], disagreements: readonly string[], over: Rec = {}): Rec {
  return Object.assign({ sourcePassManifestDigest: (block as { sourcePassManifestDigest: string }).sourcePassManifestDigest,
    passItems: [...items], disagreementItems: [...disagreements], attestation: passAttestation(block) }, over);
}

export interface Pass {
  readonly block: Rec;
  readonly row: Rec;
  readonly attestation: Rec;
}

export function pass(items: readonly string[], disagreements: readonly string[], manifestDigest: string,
  over: Rec = {}): Pass {
  const block = passBlock(items, disagreements, { sourcePassManifestDigest: manifestDigest, ...over });
  const attestation = passAttestation(block);
  return { block, attestation, row: { sourcePassManifestDigest: manifestDigest, passItems: [...items],
    disagreementItems: [...disagreements], attestation } };
}

export function passSet(...passes: Pass[]): { blocks: Rec[]; rows: Rec[]; digests: string[] } {
  return { blocks: passes.map((one) => one.block), rows: passes.map((one) => one.row),
    digests: passes.map((one) => sourcePassAttestationDigestOf(one.attestation as never)).sort() };
}
