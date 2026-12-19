import { PIVOT_FORMAT_0_2_0, type PivotDocument, type PivotRelation } from "../diagram-pivot/contract.js";
import { oefElementRefs, oefModelRefs, oefPivotKeyOf, oefRelationshipRefs } from "../diagram-pivot/oef/oef-props.js";
import { writeOef } from "../diagram-pivot/oef/oef-write.js";
import type { RefusalCode } from "../retrieval/linked/refusal.js";
import { readOfflineArchive } from "./archive-read.js";
import { ArchiveRefusal, type OfflineArchive } from "./archive-types.js";

export type OefEligibility =
  | { eligible: true; fidelity: "partial"; reasons: readonly ["archive_metadata_omitted", "identifiers_remapped"] }
  | { eligible: false; reasons: readonly ["unsupported_profile" | "unsupported_roles" | "writer_refused"] }
  | { eligible: false; reasons: readonly ["invalid_archive"]; refusal: { code: RefusalCode; reason: ArchiveRefusal["reason"] } };

function nextRank(ranks: Map<string, number>, group: string): number {
  const rank = ranks.get(group) ?? 0;
  ranks.set(group, rank + 1);
  return rank;
}

/** Checks OEF 3.1 topology independently of the lossless offline archive. */
export function archiveOefEligibility(bytes: Uint8Array): OefEligibility {
  let archive: OfflineArchive;
  try {
    archive = readOfflineArchive(bytes);
  } catch (error) {
    const refusal = error instanceof ArchiveRefusal ? error : new ArchiveRefusal("internal_error");
    return { eligible: false, reasons: ["invalid_archive"], refusal: { code: refusal.code, reason: refusal.reason } };
  }
  const { ontology, manifest } = archive;
  const profile = ontology.profile;
  if (profile !== "archimate@2") return { eligible: false, reasons: ["unsupported_profile"] };
  const elementRefs = new Map<string, readonly string[]>();
  const elementRanks = new Map<string, number>();
  const elements = ontology.entities.map(row => {
    const refs = oefElementRefs(row.type, nextRank(elementRanks, row.type));
    elementRefs.set(row.id, refs);
    return { entity: oefPivotKeyOf("element", refs), profile, type: row.type, name: row.label, parts: [], attributes: {} };
  });
  const relationRanks = new Map<string, number>();
  const relations: PivotRelation[] = [];
  for (const link of ontology.links) {
    // The admitted ontology has at least two ends, in its predicate's declared order.
    const source = link.ends[0]!, target = link.ends[1]!;
    if (link.ends.length !== 2 || source.role !== "source" || target.role !== "target") {
      return { eligible: false, reasons: ["unsupported_roles"] };
    }
    const left = elementRefs.get(source.entity)!, right = elementRefs.get(target.entity)!;
    const rank = nextRank(relationRanks, JSON.stringify([link.type, source.entity, target.entity]));
    const relation = oefPivotKeyOf("relationship", oefRelationshipRefs(link.type, left, right, rank));
    relations.push({ relation, profile, type: link.type, attributes: {}, ends: [
      { role: "source", entity: oefPivotKeyOf("element", left) },
      { role: "target", entity: oefPivotKeyOf("element", right) },
    ] });
  }
  const pivot: PivotDocument = {
    format: PIVOT_FORMAT_0_2_0,
    source: { entry: manifest.scope, fingerprint: manifest.archiveDigest, documentId: oefPivotKeyOf("model", oefModelRefs()),
      revision: manifest.engramVersion, references: [] },
    profiles: [{ id: profile, pin: profile }],
    elements, relations, views: [], digests: { document: manifest.archiveDigest, projection: {} },
  };
  const projected = writeOef(pivot);
  return projected.status === "ok"
    ? { eligible: true, fidelity: "partial", reasons: ["archive_metadata_omitted", "identifiers_remapped"] }
    : { eligible: false, reasons: ["writer_refused"] };
}
