// Hostile-input snapshotters and reference indexing for reference-standard@1 mappings (lot R5).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { CLOSED_TABLE_COLUMNS } from "./rows.js";
import { ALLOWED_SET, mappingDiag } from "./mapping-parse.js";
import { MAPPING_COLUMNS, type MappingBasis, type MappingMatch, type MappingReferenceInput, type MappingRow } from "./mapping-types.js";

export interface NodeSnapshot {
  readonly id: string;
  readonly standard: string;
  readonly version: string;
  readonly definition: string;
}

export interface ReferenceIndex {
  readonly nodeById: ReadonlyMap<string, NodeSnapshot>;
  readonly stdVersionById: ReadonlyMap<string, string>;
  readonly nodeVersionsByStd: ReadonlyMap<string, ReadonlySet<string>>;
}

const REF_KEYS: ReadonlySet<string> = new Set(["nodes", "standards", "standardVersions"]);
const NODE_KEYS: ReadonlySet<string> = new Set(CLOSED_TABLE_COLUMNS.node);
const STD_KEYS: ReadonlySet<string> = new Set(CLOSED_TABLE_COLUMNS.standard);

export function snapshotArray(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null;
  const len = value.length;
  if (typeof len !== "number" || !Number.isInteger(len) || len < 0) return null;
  let idxCount = 0;
  for (const k of Reflect.ownKeys(value)) {
    if (k === "length") continue;
    if (typeof k !== "string") return null;
    const n = Number(k);
    if (!Number.isInteger(n) || n < 0 || n >= len || String(n) !== k) return null;
    if (!Object.getOwnPropertyDescriptor(value, k)?.enumerable) return null;
    idxCount++;
  }
  if (idxCount !== len) return null;
  const out: unknown[] = [];
  for (let i = 0; i < len; i++) out.push(value[i]);
  return out;
}

function snapshotRecord(value: unknown, allowedKeys: ReadonlySet<string> | null): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Reflect.ownKeys(value);
  for (const k of keys) {
    if (typeof k !== "string" || !Object.getOwnPropertyDescriptor(value, k)?.enumerable) return null;
    if (allowedKeys !== null && !allowedKeys.has(k)) return null;
  }
  const out: Record<string, unknown> = Object.create(null);
  for (const k of keys as string[]) out[k] = (value as Record<string, unknown>)[k];
  return out;
}

export function snapshotMappingRow(raw: unknown, idx: number, diags: EngramDiagnostic[]): MappingRow | null {
  const path = `/mappings/${idx}`;
  const subj = `row_${idx}`;
  try {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      diags.push(mappingDiag("refstd-input-invalid", path, subj, "Mapping row must be an object."));
      return null;
    }
    const keys = Reflect.ownKeys(raw);
    let keyError = false;
    for (const k of keys) {
      if (typeof k === "symbol") {
        diags.push(mappingDiag("refstd-column-invalid", path, subj, "Symbol property is not allowed on mapping row."));
        keyError = true;
      } else if (!ALLOWED_SET.has(k)) {
        diags.push(mappingDiag("refstd-column-invalid", `${path}/${k}`, subj, `Foreign column "${k}" is not allowed.`));
        keyError = true;
      } else if (!Object.getOwnPropertyDescriptor(raw, k)?.enumerable) {
        diags.push(mappingDiag("refstd-column-invalid", `${path}/${k}`, subj, `Non-enumerable column "${k}" is not allowed.`));
        keyError = true;
      }
    }
    if (keyError) return null;
    const vals: Record<string, unknown> = Object.create(null);
    for (const k of keys as string[]) vals[k] = (raw as Record<string, unknown>)[k];
    for (const col of MAPPING_COLUMNS) {
      const ok = col === "note" ? (!(col in vals) || vals[col] === undefined || typeof vals[col] === "string") : (col in vals && typeof vals[col] === "string");
      if (!ok) {
        diags.push(mappingDiag("refstd-input-invalid", path, subj, "Mapping row fields must be strings."));
        return null;
      }
    }
    return {
      id: vals["id"] as string, org_ref: vals["org_ref"] as string, reference_ref: vals["reference_ref"] as string,
      reference_standard: vals["reference_standard"] as string, reference_version: vals["reference_version"] as string,
      match: vals["match"] as MappingMatch, basis: vals["basis"] as MappingBasis, note: (vals["note"] as string | undefined) ?? "",
    };
  } catch (err) {
    diags.push(mappingDiag("refstd-input-invalid", path, subj, err instanceof Error ? err.message : "Invalid mapping row."));
    return null;
  }
}

const setStdVer = (map: Map<string, string>, id: string, ver: string): boolean => {
  const prev = map.get(id);
  if (prev !== undefined && prev !== ver) return false;
  map.set(id, ver);
  return true;
};

export function indexReference(reference: MappingReferenceInput): ReferenceIndex | null {
  try {
    let rawNodes: unknown[] | null = null;
    let rawStandards: unknown[] | undefined;
    let rawStdVers: Record<string, unknown> | undefined;
    if (Array.isArray(reference)) {
      rawNodes = snapshotArray(reference);
    } else {
      const obj = snapshotRecord(reference, REF_KEYS);
      if (!obj || !("nodes" in obj)) return null;
      rawNodes = snapshotArray(obj["nodes"]);
      if ("standards" in obj && obj["standards"] !== undefined && !(rawStandards = snapshotArray(obj["standards"]) ?? undefined)) return null;
      if ("standardVersions" in obj && obj["standardVersions"] !== undefined && !(rawStdVers = snapshotRecord(obj["standardVersions"], null) ?? undefined)) return null;
    }
    if (!rawNodes) return null;
    const nodeById = new Map<string, NodeSnapshot>();
    const stdVersionById = new Map<string, string>();
    const nodeVersionsByStd = new Map<string, Set<string>>();
    for (const rawNode of rawNodes) {
      const n = snapshotRecord(rawNode, NODE_KEYS);
      if (!n || typeof n["id"] !== "string") return null;
      const standard = n["standard"] ?? ""; const version = n["version"] ?? ""; const definition = n["definition"] ?? "";
      if (typeof standard !== "string" || typeof version !== "string" || typeof definition !== "string") return null;
      nodeById.set(n["id"], { id: n["id"], standard, version, definition });
      if (standard !== "" && version !== "" && version !== "unknown") {
        const vers = nodeVersionsByStd.get(standard) ?? new Set<string>();
        vers.add(version);
        nodeVersionsByStd.set(standard, vers);
      }
    }
    for (const rawStd of rawStandards ?? []) {
      const s = snapshotRecord(rawStd, STD_KEYS);
      if (!s || typeof s["id"] !== "string" || typeof s["version"] !== "string" || !setStdVer(stdVersionById, s["id"], s["version"])) return null;
    }
    for (const k of rawStdVers ? Object.keys(rawStdVers) : []) {
      const v = rawStdVers![k];
      if (typeof v !== "string" || !setStdVer(stdVersionById, k, v)) return null;
    }
    return { nodeById, stdVersionById, nodeVersionsByStd };
  } catch {
    return null;
  }
}
