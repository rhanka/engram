// C1 (NOTE §6 row C1, amendment §4): the /2 marker `sheetColumns` view declarations — closed
// `{header, appliesTo: ["view"], yamlPath, mode: "derived"}` shapes, normalized headers unique across
// declarations, core and resolved metamodel columns (`taken`), no promotion, every RFC 6901 pointer
// eagerly valid though no cell claims it yet (C2 reads cells). Declaration order is preserved for emission
// after core/metamodel columns (C4 owns the writer); public `0.2.0` stays closed until C4.
import { normHeader } from "./diagram-import-rows.js";
import { isRecord } from "./metamodel-rows.js";
/** Closed refusals: malformed declaration, normalized-header collision, bad pointer, promoted column. */
export type ViewColumnDeclRefusal = "invalid-view-column-decl" | "duplicate-view-column" | "invalid-view-column-pointer" | "promoted-view-column";
export interface ViewColumnDecl { readonly header: string; readonly appliesTo: readonly ["view"]; readonly yamlPath: string; readonly mode: "derived" }
export type ViewColumnDeclFailure = { readonly ok: false; readonly code: ViewColumnDeclRefusal; readonly subjectRef: string };
export type ViewColumnDecls = { readonly ok: true; readonly columns: readonly ViewColumnDecl[] } | ViewColumnDeclFailure;
/** §1.1 header normalization (trim, lowercase, NFD diacritic strip, `[\s-]+` -> `_`), shared with the A1 parser. */
export const normalizeViewColumnHeader = (raw: string): string => normHeader(raw);
const HEADER_RE = /^view\.[a-z][a-z0-9_.]*$/, INDEX_RE = /^(0|[1-9][0-9]*)$/, CORE_HEADERS = ["type", "key", "value", "part"], DECL_KEYS = ["header", "appliesTo", "yamlPath", "mode"];
/** Declared presentation leaves as decoded token sequences: scalars (`theme`/`layoutMode` included) and the whole string-array `via`. */
const DECLARED_LEAVES: readonly (readonly string[])[] = [["theme"], ["layoutMode"], ["via"], ["camera", "x"], ["camera", "y"], ["camera", "zoom"], ["canvas", "width"], ["canvas", "height"], ["grid", "size"], ["grid", "snap"]];
const fail = (code: ViewColumnDeclRefusal, subjectRef: string): ViewColumnDeclFailure => Object.freeze({ ok: false, code, subjectRef });
const unescapeToken = (token: string): string => token.replace(/~1/g, "/").replace(/~0/g, "~");
/** Amendment §4: strict `~` escaping, first token `presentation`, no array indexes, a declared leaf — compared as decoded token sequences, so a `~1` inside one token never flattens into a nested leaf. */
function pointerIsDeclared(value: unknown): boolean {
  if (typeof value !== "string" || !value.startsWith("/")) return false;
  const rawTokens = value.split("/").slice(1);
  if (rawTokens.some((token) => /~(?![01])/.test(token))) return false;
  const tokens = rawTokens.map(unescapeToken), leaf = tokens.slice(1);
  return tokens[0] === "presentation" && !tokens.some((token) => INDEX_RE.test(token)) && DECLARED_LEAVES.some((decl) => decl.length === leaf.length && decl.every((token, i) => token === leaf[i]));
}
/** Lift the raw marker `sheetColumns` value; `taken` carries resolved metamodel headers to collide against. */
export function liftViewColumnDecls(raw: unknown, taken: readonly string[] = []): ViewColumnDecls {
  if (raw === undefined) return Object.freeze({ ok: true, columns: Object.freeze([]) });
  if (!Array.isArray(raw)) return fail("invalid-view-column-decl", "");
  const seen = new Set<string>([...CORE_HEADERS, ...(Array.isArray(taken) ? taken : []).filter((h): h is string => typeof h === "string").map(normHeader)]);
  const columns: ViewColumnDecl[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return fail("invalid-view-column-decl", "");
    const header = typeof entry["header"] === "string" ? normHeader(entry["header"]) : "", keys = Object.keys(entry);
    if (keys.length !== DECL_KEYS.length || !DECL_KEYS.every((key) => keys.includes(key))) return fail("invalid-view-column-decl", header);
    if (entry["mode"] === "promoted") return fail("promoted-view-column", header);
    const appliesTo = entry["appliesTo"];
    if (entry["mode"] !== "derived" || !HEADER_RE.test(header) || !Array.isArray(appliesTo) || appliesTo.length !== 1 || appliesTo[0] !== "view") return fail("invalid-view-column-decl", header);
    if (seen.has(header)) return fail("duplicate-view-column", header);
    if (!pointerIsDeclared(entry["yamlPath"])) return fail("invalid-view-column-pointer", typeof entry["yamlPath"] === "string" ? entry["yamlPath"] : "");
    seen.add(header);
    columns.push(Object.freeze({ header, appliesTo: Object.freeze(["view"] as const), yamlPath: entry["yamlPath"] as string, mode: "derived" }));
  }
  return Object.freeze({ ok: true, columns: Object.freeze(columns) });
}
