// D2: private DI-free exchange. r3.3 shares the semantic row codec with r3.2.
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { contentDiagramPreimage } from "../ontology-guardian/digests.js";
import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { comparisonProfile, deriveComparisonDocument, indexSemanticTree, reconstructSemanticTree } from "../sheet-ontology/bpmn-comparison/index.js";
import { documentIdOf, MAX_DOCUMENT_ID_UNITS } from "../sheet-ontology/bpmn-comparison/record-keys.js";
import { exportDiagramToSheetRows } from "../sheet-ontology/diagram-export.js";
import { buildDocument } from "../sheet-ontology/diagram-import-assemble.js";
import { checkLimits, groupRows, type Mk } from "../sheet-ontology/diagram-import-rows.js";
import { resolveNativeExactPin, type NativePinRefusalCode } from "../sheet-ontology/native-exact-pins.js";
import { liftSheetImportV2, type SheetImportV2Bundle, type SheetImportV2Options, type SheetImportV2Refusal } from "../sheet-ontology/sheet-import-v2.js";
import type { ResolvedMetamodel, SheetDiagnosticCode } from "../sheet-ontology/types.js";
import { BPMN_V2 } from "./bundle.js";
import { lowerToSemanticXml } from "./lower.js";
import { readBpmnXml, type BpmnXmlRefusalCode } from "./xml-read.js";
type Reason = BpmnXmlRefusalCode | NativePinRefusalCode | SheetDiagnosticCode | SheetImportV2Refusal | "noncanonical-tree" | "noncanonical-document" | "invalid-document";
export class SemanticSheetRefusal extends LinkedRefusal {
  readonly ok = false; constructor(readonly reason: Reason) { super("invalid_input"); }
}
type Options = SheetImportV2Options & { readonly maxRows?: number };
type Imported = { ok: true; bundle: SheetImportV2Bundle; rows: string[][] } | SemanticSheetRefusal;
const format = "engram.sheet-diagram/0.2.0";
const mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", code, nativeCode: code, subjectRef, message, path, row });
export function importSemanticSheet(bytes: Uint8Array, options: Options): Imported {
  try {
    const parsed = readBpmnXml(bytes); if (!parsed.ok) return new SemanticSheetRefusal(parsed.code);
    const index = indexSemanticTree(parsed.tree), documentId = documentIdOf(index.definitions.id);
    if (documentId.length > MAX_DOCUMENT_ID_UNITS) return new SemanticSheetRefusal("sheet-meta-field-invalid");
    const document = deriveComparisonDocument(index, documentId), pin = comparisonProfile(), projection = { ...BPMN_V2.declaration, profile: pin.profileId };
    const primary: ResolvedMetamodel = { ...pin, pin, projection, nativeStatus: "native-draft", sheetColumns: [], mapping: [], baseRef: null };
    const resolver = { resolve: () => null, resolveByProfileId: (id: string) => [primary].filter(p => p.profileId === id), listPins: () => [pin] };
    const encoded = exportDiagramToSheetRows({ document }, resolver); if (!encoded.ok) return new SemanticSheetRefusal(encoded.diagnostics[0]!.code);
    const rows = encoded.rows, [limit] = checkLimits(rows.length - 1, options, mk); if (limit) return new SemanticSheetRefusal(limit.code);
    rows[1]![2] = rows[1]![2]!.replace("engram.sheet-diagram/1", format);
    const grouped = groupRows(rows.slice(1).map((cells, i) => ({ cells, row: i + 2 })), rows[0]!, mk);
    if (!grouped.ok) return new SemanticSheetRefusal(grouped.diagnostics[0]!.code);
    const decoded = grouped.value.rows, { metamodel, ref, contentDigest } = pin, { profileRefs, schemaVersion, revision } = document;
    const meta = { documentId, metamodel, ref, contentDigest, profileRefs, schemaVersion, revision, format: "engram.sheet-diagram/1" as const };
    if (canonicalBytes(decoded[0]!.value) !== canonicalBytes({ ...meta, format })) return new SemanticSheetRefusal("sheet-meta-field-invalid");
    const built = buildDocument(decoded, primary, resolver, new Map([[pin.profileId, primary]]), meta, mk);
    if (!built.ok) return new SemanticSheetRefusal(built.diagnostics[0]!.code);
    const lifted = liftSheetImportV2([{ tab: "BPMN", format, documentId, pin, rows: decoded, document: built.value.document }], options);
    if (!lifted.ok) return new SemanticSheetRefusal(lifted.code);
    const verified = resolveNativeExactPin(pin, options.crypto, { content: canonicalBytes(contentDiagramPreimage(projection)), declaration: canonicalBytes(BPMN_V2.declaration) });
    if (!verified.ok) return new SemanticSheetRefusal(verified.code);
    const bundle = lifted.bundles[0]!;
    if (canonicalBytes(reconstructSemanticTree(bundle.document)) !== canonicalBytes(parsed.tree)) return new SemanticSheetRefusal("noncanonical-tree");
    if (canonicalBytes(bundle.document) !== canonicalBytes(document)) return new SemanticSheetRefusal("noncanonical-document");
    return { ok: true, bundle, rows };
  } catch { return new SemanticSheetRefusal("internal-error"); }
}
export function exportSemanticSheet(document: NativeSemanticDocument, options: Options): { ok: true; xml: string } | SemanticSheetRefusal {
  try {
    const { xml } = lowerToSemanticXml(reconstructSemanticTree(document)), checked = importSemanticSheet(new TextEncoder().encode(xml), options);
    if (!checked.ok) return checked;
    if (canonicalBytes(checked.bundle.document) !== canonicalBytes(document)) return new SemanticSheetRefusal("noncanonical-document");
    return { ok: true, xml };
  } catch { return new SemanticSheetRefusal("invalid-document"); }
}
