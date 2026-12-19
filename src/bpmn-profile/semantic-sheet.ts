// D2: private DI-free exchange. r3.3 shares the semantic row codec with r3.2.
import { canonicalBytes, tryCanonicalBytes } from "../ontology-guardian/canonical.js"; import { contentDiagramPreimage } from "../ontology-guardian/digests.js";
import { checkSemanticShape } from "../ontology-guardian/diagram-document-shape.js"; import type { NativeSemanticDocument } from "../ontology-guardian/diagram-native-types.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { comparisonProfile, deriveComparisonDocument, indexSemanticTree, reconstructSemanticTree } from "../sheet-ontology/bpmn-comparison/index.js";
import { boundedDocumentIdOf, localIdOf } from "../sheet-ontology/bpmn-comparison/record-keys.js";
import { exportDiagramToSheetRows } from "../sheet-ontology/diagram-export.js"; import { buildDocument } from "../sheet-ontology/diagram-import-assemble.js";
import { checkLimits, groupRows, type Mk } from "../sheet-ontology/diagram-import-rows.js";
import { resolveNativeExactPin, type NativePinRefusalCode } from "../sheet-ontology/native-exact-pins.js";
import { liftSheetImportV2, type SheetImportV2Bundle, type SheetImportV2Options, type SheetImportV2Refusal } from "../sheet-ontology/sheet-import-v2.js";
import type { ResolvedMetamodel, SheetDiagnosticCode } from "../sheet-ontology/types.js";
import { BPMN_V2 } from "./bundle.js";
import { BpmnLoweringError } from "./lower-tables.js"; import { lowerToSemanticXml } from "./lower.js";
import { readBpmnXml, type BpmnXmlRefusalCode } from "./xml-read.js";
type Reason = BpmnXmlRefusalCode | NativePinRefusalCode | SheetDiagnosticCode | SheetImportV2Refusal | "noncanonical-tree" | "noncanonical-document" | "invalid-document";
/** X1: where and why the reader or the sheet codec refused; `reason` stays the closed code. */
export interface SemanticSheetRefusalDetail { readonly path?: string; readonly message?: string; readonly rule?: string }
/** `path`, `rule` and `message` come from the first reader finding or sheet diagnostic; without one, `message` stays the code. */
export class SemanticSheetRefusal extends LinkedRefusal {
  readonly ok = false; declare readonly path?: string; declare readonly rule?: string;
  constructor(readonly reason: Reason, detail: SemanticSheetRefusalDetail = {}) {
    super("invalid_input"); const { path, message, rule } = detail, self = this as { path?: string; message: string; rule?: string };
    if (path !== undefined) self.path = path; if (message !== undefined) self.message = message; if (rule !== undefined) self.rule = rule;
  }
}
/** `completeDefaults` (X1, opt-in): fill omitted attributes that the pinned bpmn@2 descriptor declares with a default. */
export type SemanticSheetOptions = SheetImportV2Options & { readonly maxRows?: number; readonly completeDefaults?: boolean }; type Options = SemanticSheetOptions;
const refuse = (d: SemanticSheetRefusalDetail & { readonly code: Reason }) => new SemanticSheetRefusal(d.code, d);
const mk: Mk = (code, subjectRef, message, path = "", row = 2) => ({ origin: "engram", severity: "error", code, nativeCode: code, subjectRef, message, path, row });
export function importSemanticSheet(bytes: Uint8Array, options: Options): { ok: true; bundle: SheetImportV2Bundle; rows: string[][] } | SemanticSheetRefusal {
  try {
    const parsed = readBpmnXml(bytes, { completeDefaults: options?.completeDefaults }); if (!parsed.ok) return refuse(parsed);
    const index = indexSemanticTree(parsed.tree), documentId = boundedDocumentIdOf(index.definitions.id);
    if (documentId === undefined) return new SemanticSheetRefusal("sheet-meta-field-invalid");
    const document = deriveComparisonDocument(index, documentId), pin = comparisonProfile(), projection = { ...BPMN_V2.declaration, profile: pin.profileId };
    const primary: ResolvedMetamodel = { ...pin, pin, projection, nativeStatus: "native-draft", sheetColumns: [], mapping: [], baseRef: null };
    const resolver = { resolve: () => null, resolveByProfileId: (id: string) => [primary].filter(p => p.profileId === id), listPins: () => [pin] };
    const encoded = exportDiagramToSheetRows({ document }, resolver); if (!encoded.ok) return refuse(encoded.diagnostics[0]!);
    const format = "engram.sheet-diagram/0.2.0", rows = encoded.rows, [limit] = checkLimits(rows.length - 1, options, mk); if (limit) return refuse(limit);
    rows[1]![2] = rows[1]![2]!.replace("engram.sheet-diagram/1", format);
    const grouped = groupRows(rows.slice(1).map((cells, i) => ({ cells, row: i + 2 })), rows[0]!, mk);
    if (!grouped.ok) return refuse(grouped.diagnostics[0]!);
    const decoded = grouped.value.rows, { metamodel, ref, contentDigest } = pin, { profileRefs, schemaVersion, revision } = document;
    const meta = { documentId, metamodel, ref, contentDigest, profileRefs, schemaVersion, revision, format: "engram.sheet-diagram/1" as const };
    if (canonicalBytes(decoded[0]!.value) !== canonicalBytes({ ...meta, format })) return new SemanticSheetRefusal("sheet-meta-field-invalid");
    const built = buildDocument(decoded, primary, resolver, new Map([[pin.profileId, primary]]), meta, mk);
    if (!built.ok) return refuse(built.diagnostics[0]!);
    const host = options?.crypto, hash = host?.sha256Hex; let hashFailed = false;
    // P4 closes hash exceptions as digest mismatches. Preserve the distinction for D2.
    const crypto = typeof hash !== "function" ? host : { sha256Hex(text: string) { try { return hash.call(host, text); } catch { hashFailed = true; return ""; } } };
    const lifted = liftSheetImportV2([{ tab: "BPMN", format, documentId, pin, rows: decoded, document: built.value.document }], { crypto });
    if (!lifted.ok) return new SemanticSheetRefusal(lifted.code);
    const verified = resolveNativeExactPin(pin, crypto, { content: canonicalBytes(contentDiagramPreimage(projection)), declaration: canonicalBytes(BPMN_V2.declaration) });
    if (!verified.ok) return new SemanticSheetRefusal(hashFailed ? "internal-error" : verified.code);
    const bundle = lifted.bundles[0]!;
    if (canonicalBytes(reconstructSemanticTree(bundle.document)) !== canonicalBytes(parsed.tree)) return new SemanticSheetRefusal("noncanonical-tree");
    return canonicalBytes(bundle.document) === canonicalBytes(document) ? { ok: true, bundle, rows } : new SemanticSheetRefusal("noncanonical-document");
  } catch { return new SemanticSheetRefusal("internal-error", { message: "unexpected BPMN semantic sheet import failure" }); }
}
export function exportSemanticSheet(document: NativeSemanticDocument, options: Options): { ok: true; xml: string } | SemanticSheetRefusal {
  try {
    const original = tryCanonicalBytes(document); if (original === null || checkSemanticShape(document) !== null) return new SemanticSheetRefusal("invalid-document");
    const root = `entity:${localIdOf(document.documentId)}`; if (document.entities[root]?.id !== root) return new SemanticSheetRefusal("invalid-document");
    const { xml } = lowerToSemanticXml(reconstructSemanticTree(document)), checked = importSemanticSheet(new TextEncoder().encode(xml), options);
    if (!checked.ok) return checked;
    return canonicalBytes(checked.bundle.document) === original ? { ok: true, xml } : new SemanticSheetRefusal("noncanonical-document");
  } catch (error) {
    try { if (error instanceof BpmnLoweringError && error.findings.length) return new SemanticSheetRefusal("invalid-document"); } catch { /* untrusted throw */ }
    return new SemanticSheetRefusal("internal-error", { message: "unexpected BPMN semantic sheet export failure" });
  }
}
