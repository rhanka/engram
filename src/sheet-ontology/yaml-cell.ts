// S2a: strict YAML 1.2 Core cell parser, pure canonicalJsonBytes (parity
// with ontology-guardian/canonical.ts), newline part split. Zero `node:*`
// imports. Key order is the caller's job: canonicalJsonBytes sorts per
// RFC 8785; the canonical emitter lives in yaml-emit.ts, which this module
// never imports.
import { isAlias, isMap, isScalar, parseAllDocuments, visit } from "yaml";
import { MAX_PARTS_PER_KEY } from "./types.js";
import type { SheetDiagnosticCode } from "./types.js";

export const EXPORT_MAX_CELL_CHARS = 30_000;
export const EXPORT_MAX_CELL_LFS = 240;

export type YamlCellResult =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly code: SheetDiagnosticCode; readonly message: string; readonly nativeCode?: string };
export type SplitCellResult =
  | { readonly ok: true; readonly parts: string[] }
  | { readonly ok: false; readonly code: SheetDiagnosticCode; readonly message: string; readonly nativeCode?: string };
export interface SplitOptions {
  readonly maxParts?: number;
}

function fail(code: SheetDiagnosticCode, message: string, nativeCode?: string): { readonly ok: false; readonly code: SheetDiagnosticCode; readonly message: string; readonly nativeCode?: string } {
  return { ok: false, code, message, nativeCode };
}

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const FORBIDDEN_C0 = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;

export function parseYamlCell(raw: string): YamlCellResult {
  const text = raw.replace(/\r\n?/g, "\n");
  if (LONE_SURROGATE.test(text) || FORBIDDEN_C0.test(text)) return fail("sheet-unicode-invalid", "cell holds a lone surrogate or forbidden C0 control", "RAW_UNICODE");
  let docs;
  try {
    docs = parseAllDocuments(text, { version: "1.2", schema: "core" });
  } catch (error) {
    return fail("sheet-yaml-syntax", `YAML parse threw: ${(error as Error).message}`);
  }
  if (docs.length > 1) return fail("sheet-yaml-multi-doc", "cell holds more than one YAML document", "MULTI_DOC");
  if (docs.length === 0) return fail("sheet-yaml-not-mapping", "cell is empty", "NOT_MAPPING");
  const doc = docs[0]!;
  for (const error of doc.errors) {
    if (error.code === "TAB_AS_INDENT") return fail("sheet-unicode-invalid", error.message, error.code);
    if (error.code === "DUPLICATE_KEY") return fail("sheet-yaml-duplicate-key", error.message, error.code);
    return fail("sheet-yaml-syntax", error.message, error.code);
  }
  const bad = doc.warnings.find((w) => w.code === "BAD_DIRECTIVE"); const directiveVersion = doc.directives?.yaml.version;
  if (bad || (directiveVersion && directiveVersion !== "1.2")) return fail("sheet-yaml-syntax", bad?.message ?? `unsupported YAML directive version ${directiveVersion}`, bad?.code ?? "DIRECTIVE_VERSION");
  let edge: YamlCellResult | null = null;
  visit(doc, {
    Node(_key, node) {
      const shape = node as { tag?: unknown; anchor?: unknown };
      if (typeof shape.tag === "string") {
        edge = fail("sheet-yaml-tag-forbidden", `explicit YAML tag ${shape.tag}`, "EXPLICIT_TAG");
        return visit.BREAK;
      }
      if (isAlias(node) || shape.anchor !== undefined) {
        edge = fail("sheet-yaml-alias-forbidden", "YAML anchor, alias or merge key", "ALIAS_OR_ANCHOR");
        return visit.BREAK;
      }
      if (isScalar(node) && typeof node.value === "string" && LONE_SURROGATE.test(node.value)) {
        edge = fail("sheet-unicode-invalid", "lone surrogate inside YAML scalar", "LONE_SURROGATE");
        return visit.BREAK;
      }
      if (isMap(node)) {
        for (const pair of node.items) {
          if (!isScalar(pair.key) || typeof pair.key.value !== "string") {
            edge = fail("sheet-yaml-syntax", "mapping key is not a string", "NON_STRING_KEY");
            return visit.BREAK;
          }
          if (pair.key.value === "<<" && pair.key.type === "PLAIN") {
            edge = fail("sheet-yaml-alias-forbidden", "merge key <<", "MERGE_KEY");
            return visit.BREAK;
          }
        }
      }
      return undefined;
    },
  });
  if (edge) return edge;
  if (!isMap(doc.contents)) return fail("sheet-yaml-not-mapping", "cell value is not a YAML mapping", "NOT_MAPPING");
  return { ok: true, value: doc.toJS() as Record<string, unknown> };
}

function assertWellFormedUnicode(text: string): void {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : -1;
      if (next < 0xdc00 || next > 0xdfff) throw new Error("invalid-unicode:lone-surrogate");
      i++;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new Error("invalid-unicode:lone-surrogate");
    }
  }
}

function canonicalize(value: unknown, active: Set<object>): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("non-finite-number");
    if (Number.isInteger(value)) return String(value);
    return JSON.stringify(value) as string;
  }
  if (typeof value === "string") {
    assertWellFormedUnicode(value);
    return JSON.stringify(value) as string;
  }
  if (typeof value === "object") {
    if (active.has(value)) throw new Error("invalid-json:cycle");
    const array = Array.isArray(value);
    if (!array && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error("invalid-json:prototype");
    if (Reflect.ownKeys(value).some((key) => typeof key !== "string")) throw new Error("invalid-json:key");
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Object.keys(descriptors).filter((key) => !(array && key === "length"));
    for (const key of keys) {
      assertWellFormedUnicode(key);
      const descriptor = descriptors[key]!;
      if (!descriptor.enumerable || !("value" in descriptor)) throw new Error("invalid-json:property");
    }
    if (array && (keys.length !== value.length || keys.some((key, i) => key !== String(i)))) throw new Error("invalid-json:array");
    active.add(value);
    const bytes = array
      ? `[${keys.map((key) => canonicalize(descriptors[key]!.value, active)).join(",")}]`
      : `{${keys.sort().map((key) => `${JSON.stringify(key)}:${canonicalize(descriptors[key]!.value, active)}`).join(",")}}`;
    active.delete(value);
    return bytes;
  }
  throw new Error(`unserializable:${typeof value}`);
}

export function canonicalJsonBytes(value: unknown): string {
  return canonicalize(value, new Set());
}

export function splitCellParts(text: string, options?: SplitOptions): SplitCellResult {
  if (text.length <= EXPORT_MAX_CELL_CHARS && text.split("\n").length - 1 <= EXPORT_MAX_CELL_LFS)
    return { ok: true, parts: [text] };
  const maxParts = Math.min(Number.isFinite(options?.maxParts) ? Number(options?.maxParts) : MAX_PARTS_PER_KEY, MAX_PARTS_PER_KEY);
  const parts: string[] = [];
  let current: string[] = [];
  let chars = 0;
  for (const line of text.split("\n")) {
    if (line.length > EXPORT_MAX_CELL_CHARS)
      return fail("sheet-cell-limit-exceeded", `single line of ${line.length} chars exceeds ${EXPORT_MAX_CELL_CHARS}`, "CELL_LIMIT");
    if (current.length > 0 && (chars + 1 + line.length > EXPORT_MAX_CELL_CHARS || current.length > EXPORT_MAX_CELL_LFS)) {
      parts.push(current.join("\n"));
      current = [];
      chars = 0;
    }
    if (current.length > 0) chars += 1;
    current.push(line);
    chars += line.length;
  }
  parts.push(current.join("\n"));
  if (parts.length > maxParts)
    return fail("sheet-cell-limit-exceeded", `${parts.length} parts exceed ${maxParts}`, "CELL_LIMIT");
  return { ok: true, parts };
}

export function joinCellParts(parts: readonly string[]): string {
  return parts.join("\n");
}
