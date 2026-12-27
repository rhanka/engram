import { digestFor } from "./identity.js";
import { learningReceipt, type LearningBinding } from "./learning.js";
import type { CheckedWire } from "./wire.js";

// The authenticated host supplies the current withdrawals and their dependent
// training manifest digests for the authorized scope and purpose.
export type LearningLineage = ReadonlyMap<string, readonly string[]>;

export function learningReceiptWithLineage(
  validate: Parameters<typeof learningReceipt>[0],
  input: unknown,
  binding: LearningBinding,
  nowMs: bigint,
  lineage: LearningLineage,
): CheckedWire {
  const receipt = learningReceipt(validate, input, binding, nowMs);
  const { domain, body } = receipt.envelope;
  let revoked = false;
  const affectedManifests = new Set<string>();
  for (const root of body.roots as string[]) {
    const manifests = lineage.get(root);
    if (manifests === undefined) continue;
    revoked = true;
    for (const manifest of manifests) affectedManifests.add(manifest);
  }
  if (!revoked) return receipt;

  const revised = { ...body, eligibility: "revoked", affectedManifests: [...affectedManifests].sort() };
  return validate("learning", "receipt", { domain, body: revised, bodyDigest: digestFor(domain, revised) });
}

export function countLearningSupport(
  validate: Parameters<typeof learningReceipt>[0],
  episodes: Iterable<{ readonly input: unknown; readonly binding: LearningBinding }>,
  nowMs: bigint,
  lineage: LearningLineage,
): number {
  const roots = new Set<string>();
  for (const { input, binding } of episodes) {
    const { envelope: { body } } = learningReceiptWithLineage(validate, input, binding, nowMs, lineage);
    if (body.eligibility !== "eligible") continue;
    for (const root of body.roots as string[]) roots.add(root);
  }
  return roots.size;
}
