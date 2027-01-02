import { basename, dirname, join } from "node:path";
import { parseArchiMermaid, parseArchiMermaid0xy, printArchiMermaid0xy, type ArchiSourceTriple, type ArchiSourceTriple0xy } from "../archi-mermaid/index.js";
import { ARCHI_V1_PIN, ARCHI_0_2_0_PIN } from "../ontology-guardian/archi-profile.js";
import { ARCHI_CARDS_CONTENT, ARCHI_CARDS_CONTENT_0_1_0, ARCHI_CARDS_PIN, ARCHI_CARDS_PIN_0_1_0 } from "../ontology-guardian/archi-cards-data.js";
import type { NativeSemanticDocument0xy } from "../ontology-guardian/diagram-native-types.js";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { GENERIC_V2_PIN, GENERIC_0_3_0_PIN } from "../ontology-guardian/diagram-registry.js";
import { DIAGRAM_VIEW_SCHEMA_V2, DIAGRAM_VIEW_SCHEMA_0_3_0 } from "../ontology-guardian/diagram-schemas.js";
import { checkArchi, checkArchi0xy } from "../ontology-guardian/archi-check.js";
import { checkArchiDocumentInvariants, checkArchiManifestShape, checkArchiStage1CrossRefs, checkArchiViewSpecShape } from "../ontology-guardian/archi-shapes.js";
import type { Pin } from "../ontology-guardian/types.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";
import { migrateNativeDiagram } from "./native.js";

const formats = {
  manifest: ["engram.archi-manifest/1", "engram.archi-manifest/0.1.0"],
  view: ["engram.archi-view/1", "engram.archi-view/0.1.0"],
  mermaid: ["engram.archi-mermaid/1", "engram.archi-mermaid/0.1.0"],
} as const;
const profiles = [
  { fromRef: "archi@1", toRef: "archi@0.2.0", from: ARCHI_V1_PIN, to: ARCHI_0_2_0_PIN },
  { fromRef: "generic@2", toRef: "generic@0.3.0", from: GENERIC_V2_PIN, to: GENERIC_0_3_0_PIN },
] as const;
const cards = [ARCHI_CARDS_PIN, ARCHI_CARDS_PIN_0_1_0] as const;
const schema = [DIAGRAM_VIEW_SCHEMA_V2.pin, DIAGRAM_VIEW_SCHEMA_0_3_0.pin] as const;
const same = (left: unknown, right: unknown) => canonicalBytes(left) === canonicalBytes(right);

function exactPin(value: unknown, pin: Pin) {
  if (!isRecord(value) || !same(value, pin)) throw new Error(`Unverified ${pin.id} pin at version ${pin.version}`);
}

function convertedPins(manifest: Record<string, unknown>, current: boolean) {
  const slot = current ? 1 : 0;
  exactPin(manifest.viewSchemaPin, schema[slot]);
  if (manifest.cardsPin !== undefined) exactPin(manifest.cardsPin, cards[slot]);
  if (!Array.isArray(manifest.profilePins) || manifest.profilePins.length === 0) throw new Error("Missing Archi profilePins");
  const profilePins = manifest.profilePins.map(pin => {
    const binding = profiles.find(binding => binding.from.id === pin?.id);
    if (!binding) throw new Error(`Unknown Archi source profile: ${pin?.id}`);
    exactPin(pin, current ? binding.to : binding.from);
    return binding.to;
  });
  if (profilePins[0]?.id !== "archi" || new Set(profilePins.map(pin => pin.id)).size !== profilePins.length)
    throw new Error("Archi profilePins must begin with archi and be unique");
  return { profilePins, viewSchemaPin: schema[1], ...(manifest.cardsPin === undefined ? {} : { cardsPin: cards[1] }) };
}

export function migrateArchiJson(value: Record<string, unknown>, file: string, read: (path: string) => unknown, referenced?: Set<string>) {
  const { format } = value;
  if (format === formats.view[0] || format === formats.view[1]) {
    const issue = checkArchiViewSpecShape(value, file, format === formats.view[1])[0];
    if (issue) throw new Error(JSON.stringify(issue));
    return { ...value, format: formats.view[1] };
  }
  const current = format === formats.manifest[1];
  if (format !== formats.manifest[0] && !current) return;
  const issue = checkArchiManifestShape(value, file, current)[0];
  if (issue) throw new Error(JSON.stringify(issue));
  const next = convertedPins(value, current);
  const readLocal = (path: string) => read(join(dirname(file), path));
  const document = readLocal(value.document as string);
  if (!isRecord(document) || !Array.isArray(document.profileRefs) || !isRecord(document.entities) || !Object.hasOwn(document.entities, String(value.owningRepo)))
    throw new Error("Archi manifest document or owning repository is missing");
  migrateNativeDiagram(document);
  const views = (value.views as string[]).map(path => {
    const view = readLocal(path);
    if (!isRecord(view) || view.format !== formats.view[current ? 1 : 0]) throw new Error(`Archi manifest has a missing or mixed-format view ${path}`);
    migrateArchiJson(view, path, read);
    const id = String(view.viewId);
    if (basename(path, ".json") !== id.replace(/^view:/, "")) throw new Error(`Conflicting Archi view ${path}`);
    referenced?.add(join(dirname(file), path));
    return view as unknown as ArchiSourceTriple["views"][number];
  });
  checkSource(value as unknown as ArchiSourceTriple["manifest"],
    document as unknown as ArchiSourceTriple["document"], views, current);
  return current ? value : { ...value, ...next, format: formats.manifest[1] };
}

function checkSource(
  manifest: ArchiSourceTriple["manifest"], document: ArchiSourceTriple["document"],
  views: ArchiSourceTriple["views"], current: boolean,
) {
  const refs = manifest.profilePins.map(pin => profiles.find(binding => binding.to.id === pin.id)?.[current ? "toRef" : "fromRef"]);
  if (refs.length !== document.profileRefs.length || refs.some((ref, index) => ref !== document.profileRefs[index]))
    throw new Error("Archi manifest profile pins disagree with its document");
  if (views.some(view => view.legend) && !manifest.profilePins.some(pin => pin.id === "generic"))
    throw new Error("An Archi legend requires a generic profile pin");
  const invariants = checkArchiDocumentInvariants(document, document.documentId, current);
  const native = current ? checkArchi0xy(document as unknown as NativeSemanticDocument0xy, ARCHI_CARDS_CONTENT_0_1_0, manifest.language)
    : checkArchi(document, ARCHI_CARDS_CONTENT, manifest.language);
  const cross = checkArchiStage1CrossRefs(manifest, document, views, current);
  const issue = [...invariants, ...native, ...cross.manifestDiagnostics, ...[...cross.viewDiagnostics.values()].flat()]
    .find(diagnostic => diagnostic.severity === "error");
  if (issue) throw new Error(JSON.stringify(issue));
}

export function migrateArchiMermaid(text: string) {
  if (/^[ \t]*archi-carrier /m.test(text)) throw new Error("proof-reissue-required: re-export the carrier from verified Mermaid source");
  const format = /^%% @dl format (engram\.archi-mermaid\/[^\s]+)$/m.exec(text)?.[1];
  if (!format) {
    if (/^%% @dl format engram\./m.test(text)) throw new Error("mermaid-strict-unsupported");
    return;
  }
  const current = format === formats.mermaid[1];
  if (!current && format !== formats.mermaid[0]) throw new Error("mermaid-strict-unsupported");
  const parsed = (current ? parseArchiMermaid0xy : parseArchiMermaid)(text, { checkCanonical: true });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics[0]));
  const { manifest, document, views } = parsed.value;
  const pins = convertedPins(manifest as unknown as Record<string, unknown>, current);
  const converted = migrateNativeDiagram(document as unknown as Record<string, unknown>);
  checkSource(manifest as ArchiSourceTriple["manifest"], document as ArchiSourceTriple["document"], views as ArchiSourceTriple["views"], current);
  if (current) return text;
  const result = printArchiMermaid0xy({
    manifest: { ...manifest, ...pins, format: formats.manifest[1] },
    document: converted as unknown as NativeSemanticDocument0xy,
    views: views.map(view => ({ ...view, format: formats.view[1] })),
  } satisfies ArchiSourceTriple0xy);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics[0]));
  return result.value;
}
