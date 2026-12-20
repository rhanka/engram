import { compare, issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import type { AnnotationRow, FeatureRow, ItemKindRef } from "./plan-types.js";

export type { AnnotationRow, FeatureRow } from "./plan-types.js";
export type AnnotationTargetType = "Operation" | "Occurrence" | "Item" | "Feature";

const TARGET_FKS: Readonly<Record<AnnotationTargetType, "operationId" | "occurrenceId" | "itemId" | "featureId">> = {
  Operation: "operationId", Occurrence: "occurrenceId", Item: "itemId", Feature: "featureId",
};

export interface AnnotationRefs {
  readonly operationIds?: readonly string[];
  readonly occurrenceIds?: readonly string[];
  readonly itemIds?: readonly string[];
  readonly featureIds?: readonly string[];
}

/**
 * §3.3 Annotation: at least one of the four target FKs must be non-null
 * (mfg-annotation-target-missing). When `refs` is supplied, each non-null target FK must
 * resolve (§8.1 T5, mfg-trace-unresolved).
 */
export function checkAnnotations(
  annotations: readonly AnnotationRow[],
  refs: AnnotationRefs = {},
): MfgDiagnostic[] {
  const out: MfgDiagnostic[] = [];
  annotations.forEach((a, i) => {
    const ref = `Annotation[${i}]`;
    const targets: [string, readonly string[] | undefined][] = [
      [a.operationId ?? "", refs.operationIds],
      [a.occurrenceId ?? "", refs.occurrenceIds],
      [a.itemId ?? "", refs.itemIds],
      [a.featureId ?? "", refs.featureIds],
    ];
    if (targets.every(([id]) => id === "")) {
      out.push(issue("error", "mfg-annotation-target-missing", "nodes", ref));
      return;
    }
    for (const [id, ids] of targets) {
      if (id !== "" && ids !== undefined && !ids.includes(id)) {
        out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
      }
    }
  });
  return sortDiagnostics(out);
}

/**
 * §10.3: the annotations attached to one subject, verbatim and in deterministic id order
 * (read-side helper toward the L6 `manufactured-read-v1` contract). The input rows are never
 * mutated; only the returned array is frozen.
 */
export function annotationsFor(
  annotations: readonly AnnotationRow[],
  type: AnnotationTargetType,
  id: string,
): readonly AnnotationRow[] {
  const fk = TARGET_FKS[type];
  const matched = annotations.filter(a => a[fk] === id).sort((x, y) => compare(x.id, y.id));
  return Object.freeze(matched);
}

/**
 * §3.3 Feature: `itemId` must reference an Item (§8.1 T5, mfg-trace-unresolved) and the
 * (itemId, code) pair must be unique (mfg-identity-duplicate).
 */
export function checkFeatures(
  features: readonly FeatureRow[],
  items: readonly ItemKindRef[],
): MfgDiagnostic[] {
  const itemIds = new Set(items.map(i => i.id));
  const seen = new Set<string>();
  const out: MfgDiagnostic[] = [];
  features.forEach((f, i) => {
    const ref = `Feature[${i}]`;
    if (!itemIds.has(f.itemId)) out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
    const key = JSON.stringify([f.itemId, f.code]);
    if (seen.has(key)) out.push(issue("error", "mfg-identity-duplicate", "nodes", ref));
    else seen.add(key);
  });
  return sortDiagnostics(out);
}
