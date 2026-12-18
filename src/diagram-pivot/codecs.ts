// @sentropic/engram/codecs — bind the real projector here, outside the pure codec modules.
import { makeExportFiles } from "./export.js";
import { makeImporter } from "./import.js";
import type { CodecPort } from "./port-surface.js";
import { makePptx } from "./pptx/codec.js";
import { toPivot } from "./to-pivot.js";
import type { InflateRaw } from "./zip-read.js";

export * from "./codes.js";
export * from "./order.js";
export * from "./port.js";
export * from "./port-plan.js";
export * from "./port-change.js";
export * from "./port-check.js";
export * from "./port-surface.js";
export * from "./keys.js";
export * from "./ranks.js";
export * from "./ledger.js";
export * from "./state.js";
export * from "./state-run.js";
export * from "./report.js";
export * from "./bounds.js";
export * from "./request-schema.js";
export { validateCodecRequest, type RequestValidation } from "./request.js";
export * from "./registry.js";
export * from "./plan-check.js";
export * from "./result-check.js";
export * from "./pull-bound.js";
export * from "./xml-read.js";
export * from "./xml-write.js";
export * from "./gate.js";
export * from "./gate-check.js";
export * from "./codec-registry.js";
export * from "./carrier-json/codec.js";
export * from "./sparx-state.js";
export * from "./sparx-bind.js";
export * from "./sparx-descriptors.js";
export * from "./sparx-coverage.js";
export * from "./drawio/codec.js";
export { extractCarrierJson, type CarrierExtract, type CarrierJsonImportInput } from "./import.js";
export { FOCUS_COMPOSITION_PIN } from "./composition-schema.js";
export { PPTX_ID, PPTX_DESCRIPTOR, PPTX_ONTOLOGY, PPTX_THEME_PINS } from "./pptx/codec.js";
export * from "./erd-profile.js";
export * from "./erd-pivot.js";

const pptx = makePptx(toPivot);
export const exportFiles = makeExportFiles(pptx.exportDeck);
export const importFile = makeImporter(pptx.importer());

/** Supply a synchronous inflater that caps output during decompression at maxOutputBytes. */
export function createFileImporter({ inflateRaw }: { readonly inflateRaw: InflateRaw }): CodecPort["importFile"] {
  return makeImporter(pptx.importer(inflateRaw));
}
