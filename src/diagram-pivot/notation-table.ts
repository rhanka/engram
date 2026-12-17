// P3, OD-7(b). Regenerate both data files with scripts/gen-notation-table.mjs.
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { deepFreeze, invalid, isRecord, refuse } from "./check-internal.js";
import type { Refused } from "./port.js";
import data from "./notation-table.json" with { type: "json" };
import vocabulary from "./notation-vocabulary.json" with { type: "json" };

type Vocabulary = { readonly [K in keyof typeof vocabulary]: Readonly<typeof vocabulary[K]> };
export const NOTATION_VOCABULARY: Vocabulary = deepFreeze(vocabulary);

export type NotationSlot = string | {
  readonly attribute: string;
  readonly values: Readonly<Record<string, string>>;
  readonly default: string;
};
interface Identity {
  readonly profile: string;
  readonly type: string;
  readonly label: { readonly fr: string; readonly en: string };
}
type NodeVisual = {
  readonly role: "notation-node" | "notation-junction" | "notation-group";
  readonly shape: string;
  readonly icon?: NotationSlot;
  readonly layerToken: string;
};
type LineVisual = {
  readonly encoding: "arrow";
  readonly strokeStyle: string;
  readonly startEnd: NotationSlot;
  readonly endEnd: NotationSlot;
};
export type NotationRow = Identity & (NodeVisual | LineVisual | { readonly role: "entity-table" } | { readonly encoding: "containment" });
export interface NotationTable {
  readonly pin: Vocabulary["pin"];
  readonly rows: readonly NotationRow[];
}

const v = NOTATION_VOCABULARY;
const approved = new Map(deepFreeze(data).rows.map((row) => [JSON.stringify([row.profile, row.type]), row]));
const hasKeys = (value: object, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const member = (value: unknown, ids: readonly string[]) => typeof value === "string" && ids.includes(value);

// The profile fixes the attribute and its domain. Every branch, including the default,
// must resolve to a concrete DS id.
function slot(value: unknown, ids: readonly string[], attribute?: string): boolean {
  if (!attribute) return member(value, ids);
  const domain = attribute === "operator" ? ["and", "or"] :
    attribute === "directed" ? ["true", "false"] : ["read", "write", "read-write", "unspecified"];
  return isRecord(value) && hasKeys(value, ["attribute", "values", "default"]) &&
    value.attribute === attribute && member(value.default, ids) && isRecord(value.values) &&
    hasKeys(value.values, domain) && Object.values(value.values).every((id) => member(id, ids));
}

const identity = ["profile", "type", "label"];
const nodeFields = [...identity, "role", "shape", "layerToken"];
function validRow(row: Record<string, unknown>): row is Record<string, unknown> & NotationRow {
  const expected = approved.get(JSON.stringify([row.profile, row.type]));
  if (!expected || !isRecord(row.label) || !hasKeys(row.label, ["fr", "en"])) return false;
  if (row.label.fr !== expected.label.fr || row.label.en !== expected.label.en) return false;
  if ("role" in row) {
    if (row.role !== expected.role) return false;
    if (row.role === "entity-table") return hasKeys(row, [...identity, "role"]);
    if (!hasKeys(row, row.role === "notation-group" ? nodeFields : [...nodeFields, "icon"])) return false;
    return member(row.shape, v.shapes) && member(row.layerToken, v.layerTokens) &&
      (row.role === "notation-group" || slot(row.icon, v.icons, row.role === "notation-junction" ? "operator" : undefined));
  }
  if (row.encoding !== expected.encoding) return false;
  if (row.encoding === "containment") return hasKeys(row, [...identity, "encoding"]);
  if (row.encoding !== "arrow" || !hasKeys(row, [...identity, "encoding", "strokeStyle", "startEnd", "endEnd"])) return false;
  const access = row.type === "access" ? "accessMode" : undefined;
  return member(row.strokeStyle, v.strokeStyles) && slot(row.startEnd, v.ends, access) &&
    slot(row.endEnd, v.ends, row.type === "association" ? "directed" : access);
}

function resolve(slot: NotationSlot, branch: string) {
  return typeof slot === "object" ? slot.values[branch] ?? slot.default : slot;
}

// Check rendered combinations. Access ends use the same mode, never a Cartesian product.
export function visualKeys(row: NotationRow): Set<string> {
  const key = (...fields: unknown[]) => JSON.stringify([row.profile, ...fields]);
  if ("role" in row) {
    if (row.role === "entity-table") return new Set([key(row.role)]);
    const icons = typeof row.icon === "object" ? [row.icon.default, ...Object.values(row.icon.values)] : [row.icon];
    return new Set(icons.map((icon) => key(row.shape, icon, row.layerToken)));
  }
  if (row.encoding === "containment") return new Set([key(row.encoding)]);
  const branches = new Set([row.startEnd, row.endEnd].flatMap((end) =>
    typeof end === "object" ? Object.keys(end.values) : []));
  return new Set(["", ...branches].map((branch) =>
    key(row.encoding, resolve(row.startEnd, branch), resolve(row.endEnd, branch), row.strokeStyle)));
}

type Admission = { readonly status: "ok"; readonly table: NotationTable } | Refused;
export function readNotationTable(value: unknown): Admission {
  const bytes = tryCanonicalBytes(value);
  const table: unknown = bytes === null ? null : JSON.parse(bytes);
  if (!isRecord(table) || !hasKeys(table, ["pin", "rows"]) || tryCanonicalBytes(table.pin) !== tryCanonicalBytes(v.pin)) {
    return refuse([invalid("pin", "notation table requires the pinned diagram-notation@2 vocabulary")]);
  }
  if (!Array.isArray(table.rows) || table.rows.length !== approved.size) {
    return refuse([invalid("rows", "expected one row per concrete profile type")]);
  }
  const types = new Set<string>();
  const visuals = new Set<string>();
  const rows: NotationRow[] = [];
  for (const [index, row] of table.rows.entries()) {
    const path = `rows[${index}]`;
    if (!isRecord(row)) return refuse([invalid(path, "expected a notation row")]);
    if ("role" in row && !member(row.role, v.roles)) {
      return refuse([invalid(`${path}.role`, "unknown notation role")]);
    }
    if ("encoding" in row && !member(row.encoding, v.encodings)) {
      return refuse([invalid(`${path}.encoding`, "unknown notation encoding")]);
    }
    if (!validRow(row)) return refuse([invalid(path, "invalid notation id, field or label")]);
    const type = JSON.stringify([row.profile, row.type]);
    if (types.has(type)) return refuse([invalid(path, "duplicate profile type")]);
    types.add(type);
    for (const key of visualKeys(row)) {
      if (visuals.has(key)) return refuse([invalid(path, "duplicate visual key within profile")]);
      visuals.add(key);
    }
    rows.push(row);
  }
  return { status: "ok", table: deepFreeze({ pin: v.pin, rows }) };
}

const admission = readNotationTable(data);
if (admission.status === "refused") throw new Error(admission.diagnostics[0]?.message);
export const NOTATION_TABLE = admission.table;
