// P1: restricted SemVer MAJOR.MINOR.PATCH parser and comparator (§1); zero node:* imports.
/** Maximum value per version component: `Number.MAX_SAFE_INTEGER` (9007199254740991). */
export const MAX_VERSION_COMPONENT = Number.MAX_SAFE_INTEGER;
const MAX_STR = "9007199254740991";
const VERSION_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

export type FormatVersionTuple = readonly [major: number, minor: number, patch: number];
export type FormatVersionErrorCode = "invalid-type" | "invalid-syntax" | "component-overflow";
export type FormatVersionResult =
  | { readonly ok: true; readonly tuple: FormatVersionTuple }
  | { readonly ok: false; readonly code: FormatVersionErrorCode };

const exceedsSafeInt = (d: string): boolean => d.length > MAX_STR.length || (d.length === MAX_STR.length && d > MAX_STR);

/** Parse restricted `MAJOR.MINOR.PATCH` (each component in `[0, Number.MAX_SAFE_INTEGER]`, i.e. `9007199254740991`); never throws. */
export function parseFormatVersion(raw: string): FormatVersionResult {
  if (typeof raw !== "string") return { ok: false, code: "invalid-type" };
  const match = VERSION_RE.exec(raw);
  if (!match) return { ok: false, code: "invalid-syntax" };
  const [, majorStr, minorStr, patchStr] = match;
  if (exceedsSafeInt(majorStr!) || exceedsSafeInt(minorStr!) || exceedsSafeInt(patchStr!)) return { ok: false, code: "component-overflow" };
  return { ok: true, tuple: Object.freeze([Number(majorStr), Number(minorStr), Number(patchStr)] as const) };
}

/** Check the exact version syntax for Engram-owned contracts. */
export function isEngram0xyVersion(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const parsed = parseFormatVersion(raw);
  return parsed.ok && parsed.tuple[0] === 0 && raw === parsed.tuple.join(".");
}

/** Total order on tuples produced by `parseFormatVersion` (precondition: each component a safe integer in range). */
export function compareVersions(a: FormatVersionTuple, b: FormatVersionTuple): -1 | 0 | 1 {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
  if (a[2] !== b[2]) return a[2] < b[2] ? -1 : 1;
  return 0;
}
