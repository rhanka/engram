// §6.1 steps 1 and 4 (read-only on a semantic tree): every explicit BPMN id is
// checked for the grammar and for document-wide uniqueness before anything is
// resolved, and §3.2 refuses a derived document id longer than 200 UTF-16 units
// with the Sheet code, at `/documentId`.
import { collectTreeIds } from "../../bpmn-profile/tree-index.js";
import { BPMN_ID_PATTERN, isPlainObject, type BpmnTreeIndex } from "../../bpmn-profile/tree-types.js";
import { comparisonFault, sortComparisonDiagnostics, type BpmnComparisonDiagnostic } from "./codes.js";
import { documentIdOf, MAX_DOCUMENT_ID_UNITS } from "./record-keys.js";

export function checkComparisonIdentity(tree: unknown, treeIndex: BpmnTreeIndex): BpmnComparisonDiagnostic[] {
  const faults: BpmnComparisonDiagnostic[] = [], paths = new Map<string, string[]>();
  for (const entry of collectTreeIds(tree, treeIndex)) {
    if (!BPMN_ID_PATTERN.test(entry.id)) {
      faults.push(comparisonFault("bpmn-comparison-id-conflict", entry.id, entry.path,
        `id ${entry.id} does not match ^[A-Za-z][A-Za-z0-9_.-]{0,255}$`));
    }
    paths.set(entry.id, [...(paths.get(entry.id) ?? []), entry.path]);
  }
  for (const [id, at] of paths) {
    if (at.length > 1) {
      faults.push(comparisonFault("bpmn-comparison-id-conflict", id, at[1] as string,
        `id ${id} appears ${at.length} times; every BPMN id is unique in the Definitions`));
    }
  }
  const definitionsId = isPlainObject(tree) && typeof tree["id"] === "string" ? tree["id"] : "";
  const documentId = documentIdOf(definitionsId);
  if (definitionsId.length > 0 && documentId.length > MAX_DOCUMENT_ID_UNITS) {
    faults.push(comparisonFault("sheet-meta-field-invalid", definitionsId, "/documentId",
      `derived document id is ${documentId.length} UTF-16 units, over ${MAX_DOCUMENT_ID_UNITS}`));
  }
  return sortComparisonDiagnostics(faults);
}
