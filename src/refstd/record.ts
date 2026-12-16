import { createHash } from "node:crypto";
import { classifyPath, compareCodePoints, hasUnpairedSurrogate } from "./record-path.js";
import {
  ATTRIBUTE_USES,
  COMPOSITOR_MODELS,
  TYPE_CONTENTS,
  fail,
  type DeclarationRecord,
  type RefstdResult,
} from "./record-types.js";

export type * from "./record-types.js";
export { compareCodePoints, fail };

function escapeField(value: string): string {
  return value.replace(/[\\\t\r\n]/g, (ch) =>
    ch === "\\" ? "\\\\" : ch === "\t" ? "\\t" : ch === "\r" ? "\\r" : "\\n",
  );
}

const encodeOpt = (v: string | null | undefined): string => (v == null ? "-" : `+${v}`);

const isNonEmptyStr = (v: unknown): v is string =>
  typeof v === "string" && v.length > 0 && !hasUnpairedSurrogate(v);
const isOptStr = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || (typeof v === "string" && !hasUnpairedSurrogate(v));
const isMin = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isMax = (v: unknown, min: number): v is number | "unbounded" =>
  v === "unbounded" || (typeof v === "number" && Number.isSafeInteger(v) && v >= min);

function formatFields(rec: DeclarationRecord): string[] | null {
  if (!rec || typeof rec !== "object") return null;
  const parsed = classifyPath(rec.path);
  if (!parsed) return null;
  switch (rec.kind) {
    case "type": {
      if (parsed.state !== "type" || !TYPE_CONTENTS.has(rec.content)) return null;
      if (typeof rec.datatype !== "string" || hasUnpairedSurrogate(rec.datatype)) return null;
      const needsDt = rec.content === "simple" || rec.content === "simple-content";
      if (needsDt ? rec.datatype.length === 0 : rec.datatype.length !== 0) return null;
      return [rec.content, rec.datatype];
    }
    case "compositor": {
      if (parsed.state !== "particle" || !COMPOSITOR_MODELS.has(rec.model)) return null;
      if (!isMin(rec.min) || !isMax(rec.max, rec.min)) return null;
      return [rec.model, String(rec.min), String(rec.max)];
    }
    case "element": {
      const validPath = parsed.state === "particle" || (parsed.state === "element" && parsed.isRoot);
      if (!validPath || !isNonEmptyStr(rec.name) || !isNonEmptyStr(rec.type)) return null;
      if (typeof rec.nillable !== "boolean" || !isOptStr(rec.default) || !isOptStr(rec.fixed)) return null;
      if (rec.default != null && rec.fixed != null) return null;
      if (parsed.isRoot ? rec.min !== "" || rec.max !== "" : !isMin(rec.min) || !isMax(rec.max, rec.min)) {
        return null;
      }
      return [rec.name, String(rec.min), String(rec.max), rec.type, String(rec.nillable), encodeOpt(rec.default), encodeOpt(rec.fixed)];
    }
    case "attribute": {
      if (parsed.state !== "attribute" || !isNonEmptyStr(rec.name) || !isNonEmptyStr(rec.type)) return null;
      if (!isOptStr(rec.default) || !isOptStr(rec.fixed) || (rec.default != null && rec.fixed != null)) return null;
      if (parsed.isRoot ? rec.use !== "" : !ATTRIBUTE_USES.has(rec.use)) return null;
      return [rec.name, rec.use, rec.type, encodeOpt(rec.default), encodeOpt(rec.fixed)];
    }
    case "enum-value": {
      if (parsed.state !== "enum-value" || typeof rec.value !== "string" || hasUnpairedSurrogate(rec.value)) return null;
      return [rec.value];
    }
    default:
      return null;
  }
}

export function indexRecords(
  records: readonly DeclarationRecord[],
): RefstdResult<{ byPath: Map<string, DeclarationRecord>; lines: string[] }> {
  if (!Array.isArray(records)) return fail("refstd-record-invalid", "records must be an array");
  const byPath = new Map<string, DeclarationRecord>();
  const lines: string[] = [];
  for (const rec of records) {
    const fields = formatFields(rec);
    if (!fields) {
      const path = rec && typeof rec === "object" && typeof rec.path === "string" ? rec.path : undefined;
      return fail("refstd-record-invalid", "invalid declaration record", path);
    }
    if (byPath.has(rec.path)) {
      return fail("refstd-record-duplicate", `duplicate record path: ${rec.path}`, rec.path);
    }
    byPath.set(rec.path, rec);
    lines.push([rec.kind, rec.path, ...fields].map(escapeField).join("\t"));
  }
  return { ok: true, value: { byPath, lines } };
}

export function canonicalBytes(records: readonly DeclarationRecord[]): RefstdResult<Uint8Array> {
  const indexed = indexRecords(records);
  if (!indexed.ok) return indexed;
  const sorted = [...indexed.value.lines].sort(compareCodePoints);
  return { ok: true, value: Buffer.from(sorted.join("\n"), "utf8") };
}

export function recordDigest(records: readonly DeclarationRecord[]): RefstdResult<string> {
  const bytes = canonicalBytes(records);
  if (!bytes.ok) return bytes;
  return { ok: true, value: createHash("sha256").update(bytes.value).digest("hex") };
}
