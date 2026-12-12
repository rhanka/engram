// EM-J3a (SPEC s5.2, s5.3): the N_judge enumeration over a verified bundle.
// Judgeable exactly as the v0.3.5 projector judges: proposed trimmed value,
// non-blank quote, 64-hex resolved source snapshot. Caller-selected audit
// units are tagged `isAudit`; every other unit is a residual judge unit.
import type { CiteJudgeUnit, VerifiedCiteBundle } from "./judge-bundle.js";
import { assertVerifiedBundle } from "./judge-bundle.js";
import { closedArrayValues } from "./judge-bundle-closed.js";
import { failCite } from "./judge-bundle-write.js";
import { judgeSourceExcerpt } from "./judge-cite-prompt.js";
import { isDigest } from "../ontology-guardian/types.js";
import type { JudgeCiteUnit } from "./judge-types.js";

const trimmedText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();

function validateAuditUnitIds(value: readonly string[]): readonly string[] {
  const entries = closedArrayValues(value, "auditUnitIds");
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!trimmedText(entry)) {
      failCite("audit_unit_ids", "auditUnitIds entries must be trimmed non-empty strings");
    }
    if (seen.has(entry)) {
      failCite("audit_unit_ids", `duplicate audit unit id ${entry}`);
    }
    seen.add(entry);
  }
  return entries as readonly string[];
}

function unitIdFor(triple: string, occurrence: number): string {
  if (occurrence === 1) {
    return triple;
  }
  return `${triple}#${occurrence}`;
}

/**
 * Enumerate `N_judge` from a verified bundle in bundle order, tagging the
 * caller-selected audit units `isAudit`. Exact duplicate citations inside one
 * slot collapse to one unit; repeated citation ids with different key-bearing
 * fields keep distinct occurrence-suffixed unit ids.
 */
export function enumerateCiteJudgeUnits(
  bundle: VerifiedCiteBundle,
  auditUnitIds: readonly string[] = [],
): readonly CiteJudgeUnit[] {
  const verified = assertVerifiedBundle(bundle);
  const auditIds = validateAuditUnitIds(auditUnitIds);
  const kept: CiteJudgeUnit[] = [];
  const seenExact = new Set<string>();
  const tripleCounts = new Map<string, number>();
  for (const entity of verified.entities) {
    if (!Array.isArray(entity.slots)) {
      failCite("verified_bundle", "entity slots must be an array");
    }
    for (const slot of entity.slots) {
      if (slot.proposed === null) {
        continue;
      }
      const value = slot.proposed.value;
      if (!trimmedText(value)) {
        continue;
      }
      if (!Array.isArray(slot.citations)) {
        failCite("verified_bundle", "slot citations must be an array");
      }
      for (const citation of slot.citations) {
        const resolved = citation.sourceSha256 ?? citation.sourceId;
        if (typeof citation.quote !== "string" || citation.quote.trim() === "") {
          continue;
        }
        if (!isDigest(resolved)) {
          continue;
        }
        const quote = citation.quote;
        const exactKey = JSON.stringify([
          entity.entityId, slot.slotKey, citation.citationId, quote, resolved, value, slot.fieldPath,
        ]);
        if (seenExact.has(exactKey)) {
          continue;
        }
        seenExact.add(exactKey);
        const triple = JSON.stringify([entity.entityId, slot.slotKey, citation.citationId]);
        const occurrence = (tripleCounts.get(triple) ?? 0) + 1;
        tripleCounts.set(triple, occurrence);
        // Refuse a citation with no frozen snapshot text before any seat is dispatched (fixr2 B1).
        const snapshotText = verified.sourceTexts[resolved];
        if (snapshotText === undefined) {
          failCite(
            "source_text_missing",
            `citation ${citation.citationId} has no frozen snapshot text for source ${resolved}; refusing before dispatch`,
          );
        }
        const citationUnit: JudgeCiteUnit = Object.freeze({
          citationId: citation.citationId,
          quote,
          sourceSha256: resolved,
          value,
          fieldPath: slot.fieldPath,
        });
        kept.push(Object.freeze({
          unitId: unitIdFor(triple, occurrence),
          entityId: entity.entityId,
          slotKey: slot.slotKey,
          citation: citationUnit,
          excerpt: judgeSourceExcerpt(snapshotText, quote),
          isAudit: false,
        }));
      }
    }
  }
  const known = new Set(kept.map((unit) => unit.unitId));
  for (const auditId of auditIds) {
    if (!known.has(auditId)) {
      failCite("unknown_audit_unit", `audit unit id ${auditId} is not an enumerated judge unit`);
    }
  }
  const auditSet = new Set(auditIds);
  const tagged = kept.map((unit) => {
    if (!auditSet.has(unit.unitId)) {
      return unit;
    }
    return Object.freeze({ ...unit, isAudit: true });
  });
  return Object.freeze(tagged);
}
