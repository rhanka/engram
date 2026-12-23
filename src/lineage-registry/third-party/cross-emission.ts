import type { MetamodelDiagnosticCode } from "../../metamodel/diagnostics.js";
import { isRecord } from "../../profile-validate.js";
import type { AnyLineageId, ThirdPartyLineageId } from "./contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_SEVERITY, createThirdPartyDiagnostic, type ThirdPartyDiagnostic, type ThirdPartyDiagnosticCode } from "./diagnostics.js";
import { isBuiltinLineageId, isThirdPartyLineageGrammarId, isThirdPartyLineageId } from "./identity.js";

function diag(code: ThirdPartyDiagnosticCode | MetamodelDiagnosticCode, path: string, lineage: AnyLineageId | null, subject: string, message: string): ThirdPartyDiagnostic {
  const severity = code in THIRD_PARTY_DIAGNOSTIC_SEVERITY ? THIRD_PARTY_DIAGNOSTIC_SEVERITY[code as ThirdPartyDiagnosticCode] : "error";
  return createThirdPartyDiagnostic({ code, severity, path, lineage, subject, message });
}

const subjectOf = (doc: Record<string, unknown>): string => (typeof doc.id === "string" && doc.id.length > 0 ? doc.id : "template");

/**
 * Declaration half of `no_cross_emission` (SS4.5 item 1): local `node_types` keys carry zero colons on any
 * candidate, and a third-party lineage accepts no `file_projections` entry at all — the known kinds and
 * unknown kinds alike refuse with the reused file-shape code. `x_*` extensions never waive either check.
 * Built-in candidates keep the metamodel gate as sole owner of their projections (SS8 zero-change).
 */
export function validateNoCrossEmissionProfile(doc: unknown): readonly ThirdPartyDiagnostic[] {
  if (!isRecord(doc)) return Object.freeze([diag("MM_SYNTAX_NON_PLAIN_OBJECT", "template", null, "template", "Profile must be a plain object")]);
  const lineage: AnyLineageId | null = isBuiltinLineageId(doc.lineage) || isThirdPartyLineageGrammarId(doc.lineage) ? doc.lineage : null;
  const subject = subjectOf(doc);
  const diagnostics: ThirdPartyDiagnostic[] = [];
  if (isRecord(doc.node_types)) {
    for (const key of Object.keys(doc.node_types)) {
      if (key.includes(":")) diagnostics.push(diag("MM_TP_CROSS_EMISSION_FORBIDDEN", `node_types.${key}`, lineage, key, "Local node_types keys must not contain a colon foreign type emission"));
    }
  }
  if (isThirdPartyLineageGrammarId(doc.lineage) && doc.file_projections !== undefined) {
    if (!isRecord(doc.file_projections)) diagnostics.push(diag("MM_FILE_SHAPE_LINEAGE_FORBIDDEN", "file_projections", lineage, subject, "Third-party lineages accept no file_projections"));
    else for (const projId of Object.keys(doc.file_projections)) diagnostics.push(diag("MM_FILE_SHAPE_LINEAGE_FORBIDDEN", `file_projections.${projId}`, lineage, projId, "Third-party lineages accept no file_projections"));
  }
  return Object.freeze(diagnostics);
}

/**
 * Extraction half of `no_cross_emission` (SS4.5 item 3): the node-type membership half stays owned by
 * `validateProfileExtraction`, while this half owns the explicit-lineage disagreement — a node stating a
 * `lineage` other than the producing profile lineage, stating a non-string lineage, or minting a colon
 * qualified foreign node type refuses with `MM_TP_CROSS_EMISSION_FORBIDDEN`. Fail closed on malformed
 * extractions and non-record nodes; a node without a lineage field and without a colon type passes here.
 */
export function validateNoCrossEmissionExtraction(profileLineage: ThirdPartyLineageId, extraction: unknown): readonly ThirdPartyDiagnostic[] {
  if (!isThirdPartyLineageId(profileLineage)) {
    return Object.freeze([diag("MM_TP_CROSS_EMISSION_FORBIDDEN", "lineage", null, String(profileLineage), "Profile lineage must be a non-empty third-party lineage")]);
  }
  if (!isRecord(extraction) || !Array.isArray(extraction.nodes)) {
    return Object.freeze([diag("MM_TP_CROSS_EMISSION_FORBIDDEN", "nodes", profileLineage, "extraction", "Extraction must be a plain object with a nodes array")]);
  }
  const diagnostics: ThirdPartyDiagnostic[] = [];
  extraction.nodes.forEach((node: unknown, i: number) => {
    const subject = isRecord(node) && typeof node.id === "string" && node.id.length > 0 ? node.id : `nodes[${i}]`;
    if (!isRecord(node)) { diagnostics.push(diag("MM_TP_CROSS_EMISSION_FORBIDDEN", `nodes[${i}]`, profileLineage, subject, "Extraction node must be a plain object")); return; }
    if (Object.hasOwn(node, "lineage") && node.lineage !== profileLineage) {
      diagnostics.push(diag("MM_TP_CROSS_EMISSION_FORBIDDEN", `nodes[${i}].lineage`, profileLineage, subject, `Extraction node lineage ${String(node.lineage)} differs from producing profile lineage ${profileLineage}`));
    }
    if (typeof node.node_type === "string" && node.node_type.includes(":")) {
      diagnostics.push(diag("MM_TP_CROSS_EMISSION_FORBIDDEN", `nodes[${i}].node_type`, profileLineage, subject, `Extraction node_type ${node.node_type} mints a foreign colon qualified type`));
    }
  });
  return Object.freeze(diagnostics);
}
