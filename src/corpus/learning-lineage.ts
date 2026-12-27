import { digestFor } from "./identity.js";
import { learningReceipt, type LearningBinding } from "./learning.js";
import type { CheckedWire } from "./wire.js";

const contextFields = ["producer", "scope", "purpose", "policyDigest", "trainingPurpose", "split"] as const;
const digestPattern = /^sha256:[0-9a-f]{64}$/;

interface RootEdges {
  readonly derivedRoots: readonly string[];
  readonly manifests: readonly string[];
}

// The authenticated host attests a current and complete snapshot for this context.
// Every withdrawn or reachable root and every reachable manifest needs an explicit entry.
// Empty lists attest zero direct dependants of that kind.
export interface LearningLineage {
  readonly context: Pick<LearningBinding, (typeof contextFields)[number]>;
  readonly withdrawnRoots: ReadonlySet<string>;
  // Each edge points from a source root to a derived root or a committed manifest.
  readonly rootEdges: ReadonlyMap<string, RootEdges>;
  // Each edge points from a base manifest to a manifest that depends on it.
  readonly manifestEdges: ReadonlyMap<string, readonly string[]>;
}

export class LearningLineageRefusal extends Error {
  readonly code = "missing-adjacency";

  constructor(readonly kind: "root" | "manifest", readonly digest: string) {
    super(`Missing learning lineage ${kind} adjacency for ${digest}`);
    this.name = "LearningLineageRefusal";
  }
}

function addDigests(target: Set<string>, values: unknown, kind: "root" | "manifest"): void {
  if (!Array.isArray(values)) throw new Error(`Invalid learning lineage ${kind} edges`);
  for (const value of values) {
    if (typeof value !== "string" || !digestPattern.test(value)) {
      throw new Error(`Invalid learning lineage ${kind} digest`);
    }
    target.add(value);
  }
}

function dependants(withdrawnRoot: string, lineage: LearningLineage) {
  const roots = new Set<string>();
  const manifests = new Set<string>();
  addDigests(roots, [withdrawnRoot], "root");
  // Set iteration visits newly added digests once, even when edges form a cycle.
  for (const root of roots) {
    if (!lineage.rootEdges.has(root)) throw new LearningLineageRefusal("root", root);
    const edges = lineage.rootEdges.get(root);
    addDigests(roots, edges?.derivedRoots, "root");
    addDigests(manifests, edges?.manifests, "manifest");
  }
  for (const manifest of manifests) {
    if (!lineage.manifestEdges.has(manifest)) throw new LearningLineageRefusal("manifest", manifest);
    addDigests(manifests, lineage.manifestEdges.get(manifest), "manifest");
  }
  return { roots, manifests };
}

export function learningReceiptWithLineage(
  validate: Parameters<typeof learningReceipt>[0],
  input: unknown,
  binding: LearningBinding,
  nowMs: bigint,
  lineage: LearningLineage,
): CheckedWire {
  const receipt = learningReceipt(validate, input, binding, nowMs);
  for (const field of contextFields) {
    if (lineage.context[field] !== binding[field]) throw new Error(`Learning lineage context mismatch for ${field}`);
  }

  const { domain, body } = receipt.envelope;
  const roots = body.roots as string[];
  let revoked = false;
  const affectedManifests = new Set<string>();
  for (const withdrawnRoot of lineage.withdrawnRoots) {
    const affected = dependants(withdrawnRoot, lineage);
    if (
      !affected.manifests.has(body.baseDigest as string) &&
      !affected.manifests.has(body.dependentManifest as string) &&
      !roots.some((root) => affected.roots.has(root))
    ) continue;
    revoked = true;
    // A match reports the full set of manifests affected by this withdrawal.
    for (const manifest of affected.manifests) affectedManifests.add(manifest);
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
