import { invalid, isRecord, refuse } from "../check-internal.js";
import { METADATA_DIALECTS, type MetadataBinding, type MetadataBindings } from "../metadata-bind.js";
import type { CodecState } from "../port.js";
import type { DocumentExtensionHolder } from "../sparx-ext.js";
import type { SparxDupVerdict } from "../sparx-ids.js";
import type { XmlElement } from "../xml-read.js";
import type { XmiAdmitRefused } from "./xmi-admit-metadata.js";
import { XMI_PINNED_UML_NS, type XmiInventoryPins } from "./xmi-inventory.js";
import type { XmiSchemaByteEvidence, XmiSchemaPin } from "./xmi-schema-pin.js";

const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const BIND_FIELDS = ["tool", "extender", "sourceId", "pivotKey"] as const;

export interface XmiAdmitOptions {
  readonly strict?: boolean; readonly mappedTagKeys?: readonly string[]; readonly state?: CodecState;
  readonly bindings?: MetadataBindings; readonly tool?: string;
  readonly derivedIds?: Readonly<Record<string, readonly string[]>>; readonly pins?: XmiInventoryPins;
  /** Externally verified schema-byte evidence, never the descriptor digest. Absent keeps the draft standing. */
  readonly schemaByteEvidence?: XmiSchemaByteEvidence;
}
export interface XmiBoundItem {
  readonly sourceId: string; readonly pivotKey: string; readonly part: "model" | "d2-cross-part";
  readonly locations: readonly { readonly part: "model" | "extension"; readonly position: number }[];
}
export type XmiAdmitResult =
  | {
      readonly status: "ok";
      readonly target: { readonly xmiVersion: "2.5.1"; readonly umlVersion: "2.5.1"; readonly tool: string };
      readonly schemaPin: XmiSchemaPin;
      readonly root: XmlElement; readonly verdicts: readonly SparxDupVerdict[]; readonly bound: readonly XmiBoundItem[];
      readonly unbound: readonly SparxDupVerdict[]; readonly holder: DocumentExtensionHolder;
      readonly state?: CodecState; readonly bindings?: MetadataBindings;
    }
  | XmiAdmitRefused;

const denseStrings = (v: unknown): v is readonly string[] => {
  if (!Array.isArray(v)) return false;
  for (let i = 0; i < v.length; i += 1) if (!Object.hasOwn(v, i) || typeof v[i] !== "string") return false;
  return true;
};
const validBinding = (b: unknown): b is MetadataBinding =>
  isRecord(b) && (METADATA_DIALECTS as readonly string[]).includes(b.dialect as string) &&
  BIND_FIELDS.every((f) => typeof b[f] === "string" && (b[f] as string).trim() !== "");
const denseBindings = (v: unknown): v is MetadataBindings => {
  if (!Array.isArray(v)) return false;
  for (let i = 0; i < v.length; i += 1) if (!Object.hasOwn(v, i) || !validBinding(v[i])) return false;
  return true;
};

/** Validates admission option containers and entries before lookup so sparse arrays never throw. */
export function validateXmiOptions(options: unknown): XmiAdmitRefused | undefined {
  if (options === undefined) return undefined;
  if (!isRecord(options)) return refuse([invalid("options", "options must be an object")]);
  if (options.strict !== undefined && typeof options.strict !== "boolean") return refuse([invalid("options.strict", "strict must be a boolean")]);
  if (options.tool !== undefined && typeof options.tool !== "string") return refuse([invalid("options.tool", "tool must be a string")]);
  if (options.mappedTagKeys !== undefined && !denseStrings(options.mappedTagKeys)) {
    return refuse([invalid("options.mappedTagKeys", "mappedTagKeys must be a dense array of strings")]);
  }
  if (options.bindings !== undefined && !denseBindings(options.bindings)) {
    return refuse([invalid("options.bindings", "bindings must be a dense array of valid binding entries")]);
  }
  if (options.derivedIds !== undefined && (!isRecord(options.derivedIds) || Object.values(options.derivedIds).some((v) => !denseStrings(v)))) {
    return refuse([invalid("options.derivedIds", "derivedIds must map keys to dense string arrays")]);
  }
  return undefined;
}

/** Extends the active XML namespace prefix map with declarations on `el`. */
export function nextScope(parent: ReadonlyMap<string, string>, el: XmlElement): ReadonlyMap<string, string> {
  const decls = el.attributes.filter((a) => a.namespaceURI === XMLNS_NS);
  if (decls.length === 0) return parent;
  const out = new Map(parent);
  for (const a of decls) out.set(a.name === "xmlns" ? "" : a.name.slice(6), a.value);
  return out;
}

/** Resolves an `xmi:type` QName against in-scope namespaces to its canonical `uml:<local>` key. */
export function resolveXmiType(raw: string, scope: ReadonlyMap<string, string>): string | undefined {
  const idx = raw.indexOf(":");
  if (idx === -1) return scope.get("") === XMI_PINNED_UML_NS ? `uml:${raw}` : undefined;
  if (idx === 0 || idx === raw.length - 1 || raw.indexOf(":", idx + 1) !== -1) return undefined;
  return scope.get(raw.slice(0, idx)) === XMI_PINNED_UML_NS ? `uml:${raw.slice(idx + 1)}` : undefined;
}
