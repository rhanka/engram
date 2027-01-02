import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { NATIVE_DECLARATIONS_0XY } from "./metamodel-export.js";
import { contentPreimage, parseMetamodelRows } from "./metamodel-rows.js";
import { resolveNativeExactPin0xy } from "./native-exact-pins.js";
import type { SheetImportV2Tab } from "./sheet-import-v2.js";
import { SheetV2Refusal } from "./sheet-rows-v2.js";
import type { SheetCryptoPort, SheetTab } from "./types.js";
import { readIndex } from "./workbook-validate.js";

export function sheetIndexTuples(tabs: readonly SheetImportV2Tab[], bundles: readonly { readonly views: Readonly<Record<string, unknown>> }[]) {
  return tabs.flatMap((tab, i) => {
    const views = Object.keys(bundles[i]!.views);
    return (views.length ? views : [""]).map(view => [tab.documentId, view, tab.tab, tab.pin.metamodel, tab.pin.ref]);
  });
}

export function checkCurrentMetamodelTab(
  tab: SheetTab, tabs: readonly SheetImportV2Tab[], bundles: readonly { readonly views: Readonly<Record<string, unknown>> }[], crypto: SheetCryptoPort,
) {
  const entries = parseMetamodelRows(tab.rows, { current: true });
  if (!entries.ok) {
    const diagnostic = entries.diagnostics[0]!;
    throw new SheetV2Refusal(diagnostic.code, tab.name, diagnostic.subjectRef, diagnostic.row);
  }
  for (const { projection, metamodel, ref, value } of entries.entries) {
    const declaration = NATIVE_DECLARATIONS_0XY[projection?.profile ?? ""];
    const verified = resolveNativeExactPin0xy({ metamodel, ref, namespace: "engram", contentDigest: String(value.contentDigest) }, crypto, {
      ...(declaration ? { declaration: canonicalBytes(declaration) } : {}),
      ...(projection ? { content: canonicalBytes(contentPreimage(projection)) } : {}),
    });
    if (!verified.ok) throw new SheetV2Refusal(verified.code, tab.name, `${metamodel}@${ref}`);
  }
  const index = readIndex(tab);
  if (index.kind === "absent") return;
  const sorted = (tuples: readonly (readonly string[])[]) => tuples.map(tuple => canonicalBytes(tuple)).sort().join("\n");
  if (index.kind !== "read" || index.key !== "index/0.1.0" || sorted(index.tuples) !== sorted(sheetIndexTuples(tabs, bundles)))
    throw new SheetV2Refusal("sheet-index-stale", tab.name, "_workbook", index.row);
}
