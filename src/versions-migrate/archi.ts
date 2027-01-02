import { basename, dirname, join } from "node:path";
import { decodeArchiCarrier, encodeArchiCarrier, parseArchiMermaid, printArchiMermaid, type ArchiSourceTriple } from "../archi-mermaid/index.js";
import { ARCHI_V1_PIN, ARCHI_0_2_0_PIN } from "../ontology-guardian/archi-profile.js";
import { ARCHI_CARDS_PIN, ARCHI_CARDS_PIN_0_1_0 } from "../ontology-guardian/archi-cards-data.js";
import type { NativeSemanticDocument0xy } from "../ontology-guardian/diagram-native-types.js";
import { canonicalBytes, sha256Hex } from "../ontology-guardian/canonical.js";
import { GENERIC_V2_PIN, GENERIC_0_3_0_PIN } from "../ontology-guardian/diagram-registry.js";
import { DIAGRAM_VIEW_SCHEMA_V2, DIAGRAM_VIEW_SCHEMA_0_3_0 } from "../ontology-guardian/diagram-schemas.js";
import { checkArchiManifestShape, checkArchiViewSpecShape } from "../ontology-guardian/archi-shapes.js";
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
  if (new Set(profilePins.map(pin => pin.id)).size !== profilePins.length) throw new Error("Duplicate Archi profilePins");
  return { profilePins, viewSchemaPin: schema[1], ...(manifest.cardsPin === undefined ? {} : { cardsPin: cards[1] }) };
}

export function migrateArchiJson(value: Record<string, unknown>, file: string, read: (path: string) => unknown) {
  const { format } = value;
  if (format === formats.view[0] || format === formats.view[1]) {
    const issue = checkArchiViewSpecShape({ ...value, format: formats.view[0] })[0];
    if (issue) throw new Error(JSON.stringify(issue));
    return { ...value, format: formats.view[1] };
  }
  const current = format === formats.manifest[1];
  if (format !== formats.manifest[0] && !current) return;
  const issue = checkArchiManifestShape({ ...value, format: formats.manifest[0] })[0];
  if (issue) throw new Error(JSON.stringify(issue));
  const next = convertedPins(value, current);
  const readLocal = (path: string) => read(join(dirname(file), path));
  const document = readLocal(value.document as string);
  if (!isRecord(document) || !Array.isArray(document.profileRefs) || !isRecord(document.entities) || !Object.hasOwn(document.entities, String(value.owningRepo)))
    throw new Error("Archi manifest document or owning repository is missing");
  migrateNativeDiagram(document);
  const refs = next.profilePins.map(pin => profiles.find(binding => binding.to.id === pin.id)![current ? "toRef" : "fromRef"]);
  const documentRefs = document.profileRefs;
  if (refs.length !== documentRefs.length || refs.some(ref => !documentRefs.includes(ref)))
    throw new Error("Archi manifest profile pins disagree with its document");
  const viewIds = new Set<string>();
  for (const path of value.views as string[]) {
    const view = readLocal(path);
    if (!isRecord(view) || view.format !== formats.view[current ? 1 : 0]) throw new Error(`Archi manifest has a missing or mixed-format view ${path}`);
    migrateArchiJson(view, path, read);
    const id = String(view.viewId);
    if (viewIds.has(id) || basename(path, ".json") !== id.replace(/^view:/, "")) throw new Error(`Conflicting Archi view ${path}`);
    viewIds.add(id);
    for (const ref of [...view.draw as string[], ...view.collapsed as string[]])
      if (!Object.hasOwn(document.entities, ref)) throw new Error(`Archi view ${path} references unknown entity ${ref}`);
  }
  return current ? value : { ...value, ...next, format: formats.manifest[1] };
}

function pinText(pin: Pin): string {
  return `${pin.id} ${pin.version} ${pin.contentDigest}`;
}

function mapHeader(text: string, toCurrent: boolean) {
  const from = toCurrent ? 0 : 1, to = toCurrent ? 1 : 0;
  const pairs: [string, string][] = [
    [`format ${formats.mermaid[from]}`, `format ${formats.mermaid[to]}`],
    [`schema ${toCurrent ? "1.1" : "0.2.0"}`, `schema ${toCurrent ? "0.2.0" : "1.1"}`],
    [`pin cards ${pinText(cards[from])}`, `pin cards ${pinText(cards[to])}`],
    [`pin view-schema ${pinText(schema[from])}`, `pin view-schema ${pinText(schema[to])}`],
    ...profiles.flatMap(({ fromRef, toRef, from: oldPin, to: newPin }): [string, string][] => [
      [`profile ${toCurrent ? fromRef : toRef}`, `profile ${toCurrent ? toRef : fromRef}`],
      [`pin profile ${pinText(toCurrent ? oldPin : newPin)}`, `pin profile ${pinText(toCurrent ? newPin : oldPin)}`],
    ]),
  ];
  const lines = new Map(pairs);
  return text.replace(/^%% @dl ((?:format|schema|pin|profile) .+)$/gm, (line, field: string) => {
    const replacement = lines.get(field);
    if (replacement === undefined) throw new Error(`Unverified Mermaid selector or pin: ${field}`);
    return `%% @dl ${replacement}`;
  });
}

function readArchiMermaid(text: string): ArchiSourceTriple {
  const parsed = parseArchiMermaid(text, { checkCanonical: true });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics[0]));
  convertedPins(parsed.value.manifest as unknown as Record<string, unknown>, false);
  return parsed.value;
}

export interface ArchiSourceTriple0xy {
  readonly manifest: Omit<ArchiSourceTriple["manifest"], "format"> & { readonly format: typeof formats.manifest[1] };
  readonly document: NativeSemanticDocument0xy;
  readonly views: readonly (Omit<ArchiSourceTriple["views"][number], "format"> & { readonly format: typeof formats.view[1] })[];
}

export function parseArchiMermaid0xy(text: string): ArchiSourceTriple0xy {
  const { manifest, document, views } = readArchiMermaid(mapHeader(text, false));
  const current = migrateNativeDiagram(document as unknown as Record<string, unknown>);
  return {
    manifest: { ...manifest, ...convertedPins(manifest as unknown as Record<string, unknown>, false), format: formats.manifest[1] },
    document: current as unknown as NativeSemanticDocument0xy,
    views: views.map(view => ({ ...view, format: formats.view[1] })),
  };
}

export function printArchiMermaid0xy(triple: ArchiSourceTriple0xy): string {
  const { manifest, document, views } = structuredClone(triple);
  if (manifest.format !== formats.manifest[1] || views.some(view => view.format !== formats.view[1]))
    throw new Error("mermaid-strict-unsupported");
  convertedPins(manifest as unknown as Record<string, unknown>, true);
  migrateNativeDiagram(document as unknown as Record<string, unknown>);
  const oldProfile = (ref: string) => {
    const found = profiles.find(binding => binding.toRef === ref);
    if (!found) throw new Error(`Unsupported Archi Mermaid profile ${ref}`);
    return found.fromRef;
  };
  const records = <T extends { profile: string }>(table: Readonly<Record<string, T>>) =>
    Object.fromEntries(Object.entries(table).map(([key, row]) => [key, { ...row, profile: oldProfile(row.profile) }]));
  const result = printArchiMermaid({
    manifest: {
      ...manifest, format: formats.manifest[0], viewSchemaPin: schema[0],
      ...(manifest.cardsPin ? { cardsPin: cards[0] } : {}),
      profilePins: manifest.profilePins.map(pin => profiles.find(binding => binding.to.id === pin.id)!.from),
    },
    document: { ...document, schemaVersion: { major: 1, minor: 1 }, profileRefs: document.profileRefs.map(oldProfile),
      entities: records(document.entities), relations: records(document.relations) },
    views: views.map(view => ({ ...view, format: formats.view[0] })),
  });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics[0]));
  return mapHeader(result.value, true);
}

export function encodeArchiCarrier0xy(input: { readonly text: string; readonly view: string; readonly collapsed: readonly string[] }): string {
  const { text, view, collapsed } = structuredClone(input);
  const converted = encodeArchiCarrier({ text: mapHeader(text, false), view, collapsed });
  if (!converted.ok) throw new Error(JSON.stringify(converted.diagnostics[0]));
  const end = converted.value.indexOf("\n");
  const header = converted.value.slice(0, end)
    .replace("archi-carrier 1 text=engram.archi-mermaid/1", "archi-carrier 0.1.0 text=engram.archi-mermaid/0.1.0")
    .replace(/sha256=[a-f0-9]{64}/, "sha256=" + sha256Hex(text));
  return header + "\n" + text;
}

export function decodeArchiCarrier0xy(frame: string) {
  const end = frame.indexOf("\n"), header = frame.slice(0, end), text = frame.slice(end + 1);
  const claim = /^archi-carrier 0\.1\.0 text=engram\.archi-mermaid\/0\.1\.0 sha256=([0-9a-f]{64})( .+)$/.exec(header);
  if (!claim || end < 0 || claim[1] !== sha256Hex(text)) throw new Error("export-stale");
  const legacy = mapHeader(text, false);
  const result = decodeArchiCarrier(`archi-carrier 1 text=engram.archi-mermaid/1 sha256=${sha256Hex(legacy)}${claim[2]}\n${legacy}`);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics[0]));
  return { ...result.value, text, sha256: claim[1] };
}

export function migrateArchiMermaid(text: string) {
  if (/^archi-carrier /m.test(text)) throw new Error("proof-reissue-required: re-export the carrier from verified Mermaid source");
  const current = text.includes(`%% @dl format ${formats.mermaid[1]}`);
  if (!current && !text.includes(`%% @dl format ${formats.mermaid[0]}`)) {
    if (/^%% @dl format engram\.archi-mermaid/m.test(text)) throw new Error("mermaid-strict-unsupported");
    return;
  }
  const old = current ? mapHeader(text, false) : text;
  const { document } = readArchiMermaid(old);
  migrateNativeDiagram(document as unknown as Record<string, unknown>);
  const output = current ? text : mapHeader(text, true);
  parseArchiMermaid0xy(output);
  return output;
}
