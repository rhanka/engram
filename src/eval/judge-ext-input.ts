import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { EXT_PAYLOAD_KINDS, type ExtJudgePayload } from "./judge-ext-payload-types.js";
import type { ExtUnitKind } from "./judge-ext-types.js";
import { EXT_INPUT_REFUSAL_CODES, RefusalError, closedArray, closedRecord, need, validatePayload,
  type CheckOpts, type ExtInputRefusalCode } from "./judge-ext-input-payload.js";

export { EXT_INPUT_REFUSAL_CODES, type ExtInputRefusalCode };
export const EXT_INPUT_SCHEMA = "engram.eval.ext-input/v0";
export const EXT_INPUT_MANIFEST_SCHEMA = "engram.eval.ext-input-manifest/v0";
export type ExtDigest = string;
export interface ExtInputUnit { readonly schema: typeof EXT_INPUT_SCHEMA; readonly unitId: ExtDigest; readonly kind: ExtUnitKind;
  readonly sourceSha256: ExtDigest; readonly cardDigest: ExtDigest; readonly payload: ExtJudgePayload; }
export interface ExtInputManifest { readonly schema: typeof EXT_INPUT_MANIFEST_SCHEMA; readonly cardDigest: ExtDigest;
  readonly units: readonly ExtDigest[]; readonly diagnosticOnly: readonly ExtDigest[]; }
export interface ExtInputRefusal { readonly line: number; readonly code: ExtInputRefusalCode; readonly detail: string }
export interface ReadExtInputOptions extends CheckOpts { readonly resolveSource?: (sha: ExtDigest) => string | undefined }
export type ExtInputResult = { readonly ok: true; readonly units: readonly ExtInputUnit[]; readonly diagnosticOnly: readonly ExtDigest[] }
  | { readonly ok: false; readonly refusals: readonly ExtInputRefusal[] };
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const ENV_KEYS = ["schema", "unitId", "kind", "sourceSha256", "cardDigest", "payload"] as const;
const isExtDigest = (v: unknown): v is ExtDigest => typeof v === "string" && DIGEST_RE.test(v);
const toRefusal = (line: number, err: unknown): ExtInputRefusal => Object.freeze(err instanceof RefusalError
  ? { line, code: err.code, detail: err.message } : { line, code: "INVALID_EXT_INPUT_SCHEMA", detail: "unexpected input error" });
function noDuplicateJsonKeys(line: string): boolean {
  const stack: Array<{ obj: boolean; keys?: Set<string>; wantKey?: boolean }> = [];
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!, top = stack[stack.length - 1];
    if (ch === "\"") {
      const start = i++;
      while (i < line.length && line[i] !== "\"") i += line[i] === "\\" ? 2 : 1;
      if (top?.obj && top.wantKey) {
        const key = JSON.parse(line.slice(start, i + 1)) as string;
        if (top.keys!.has(key)) return false;
        top.keys!.add(key);
        top.wantKey = false;
      }
    } else if (ch === "{") stack.push({ obj: true, keys: new Set(), wantKey: true });
    else if (ch === "[") stack.push({ obj: false });
    else if (ch === "}" || ch === "]") stack.pop();
    else if ((ch === "," || ch === ":") && top?.obj) top.wantKey = ch === ",";
  }
  return true;
}
function uniqueDigests(raw: unknown, what: string): { readonly list: readonly string[]; readonly set: ReadonlySet<string> } {
  const list: string[] = [], set = new Set<string>();
  for (const u of closedArray(raw, what)) {
    need(isExtDigest(u), "INVALID_EXT_INPUT_DIGEST", `${what} digest invalid`);
    need(!set.has(u), "INVALID_EXT_INPUT_MANIFEST", `duplicate in ${what}`);
    set.add(u);
    list.push(u);
  }
  return { list: Object.freeze(list), set };
}
function parseManifest(raw: unknown): { readonly manifest: ExtInputManifest; readonly unitSet: ReadonlySet<string> } {
  const m = closedRecord(raw, ["schema", "cardDigest", "units", "diagnosticOnly"], [], "manifest");
  need(m.schema === EXT_INPUT_MANIFEST_SCHEMA && isExtDigest(m.cardDigest), "INVALID_EXT_INPUT_SCHEMA", "manifest header invalid");
  const u = uniqueDigests(m.units, "manifest.units"), d = uniqueDigests(m.diagnosticOnly, "manifest.diagnosticOnly");
  need(d.list.every((id) => u.set.has(id)), "INVALID_EXT_INPUT_MANIFEST", "diagnosticOnly not subset of units");
  return { manifest: Object.freeze({ schema: EXT_INPUT_MANIFEST_SCHEMA, cardDigest: m.cardDigest, units: u.list, diagnosticOnly: d.list }), unitSet: u.set };
}
function verifySource(unit: ExtInputUnit, resolve: (sha: ExtDigest) => string | undefined): void {
  let src: unknown;
  try { src = resolve(unit.sourceSha256); } catch { throw new RefusalError("INVALID_EXT_INPUT_EVIDENCE", "source resolver threw"); }
  need(typeof src === "string", "INVALID_EXT_INPUT_EVIDENCE", "source not found");
  const ex = unit.payload.kind === "absence" ? unit.payload.checkedRegion : unit.payload.sourceExcerpt;
  need(ex.end <= src.length && src.slice(ex.start, ex.end) === ex.text, "INVALID_EXT_INPUT_EVIDENCE", "source slice mismatch");
  if (unit.payload.kind === "absence" && unit.payload.scope === "whole-source")
    need(ex.start === 0 && ex.end === src.length && ex.text === src, "INVALID_EXT_INPUT_EVIDENCE", "whole-source mismatch");
}
function cloneSet(v: unknown, what: string): ReadonlySet<string> {
  need(v instanceof Set && Reflect.ownKeys(v).length === 0, "INVALID_EXT_INPUT_SCHEMA", `${what} must be clean Set`);
  return new Set(Set.prototype.values.call(v) as Iterable<string>);
}
export function readExtInput(jsonl: string, manifest: unknown, options: ReadExtInputOptions): ExtInputResult {
  try {
    const o = closedRecord(options, ["absenceTokens"], ["resolveSource", "roundLabels", "currencies"], "options");
    const checkOpts: CheckOpts = {
      absenceTokens: cloneSet(o.absenceTokens, "absenceTokens"),
      ...(o.roundLabels !== undefined ? { roundLabels: cloneSet(o.roundLabels, "roundLabels") } : {}),
      ...(o.currencies !== undefined ? { currencies: cloneSet(o.currencies, "currencies") } : {}),
    };
    const resolve = o.resolveSource as ((sha: ExtDigest) => string | undefined) | undefined;
    need(resolve === undefined || typeof resolve === "function", "INVALID_EXT_INPUT_SCHEMA", "resolveSource must be function");
    const { manifest: man, unitSet } = parseManifest(manifest);
    need(typeof jsonl === "string" && !jsonl.startsWith("\uFEFF"), "INVALID_EXT_INPUT_BYTES", "invalid jsonl input");
    const lines = jsonl === "" ? [] : (jsonl.endsWith("\n") ? jsonl.slice(0, -1) : jsonl).split("\n");
    const units: ExtInputUnit[] = [], refusals: ExtInputRefusal[] = [], seen = new Set<string>();
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx]!;
      try {
        need(!line.endsWith("\r") && line.trim().length > 0, "INVALID_EXT_INPUT_BYTES", "invalid line terminator or blank");
        let parsed: unknown;
        try { parsed = JSON.parse(line); } catch { throw new RefusalError("INVALID_EXT_INPUT_BYTES", "invalid JSON"); }
        need(noDuplicateJsonKeys(line) && tryCanonicalBytes(parsed) !== null, "INVALID_EXT_INPUT_BYTES", "non-canonical or duplicate JSON key");
        const env = closedRecord(parsed, ENV_KEYS, [], "envelope");
        need(env.schema === EXT_INPUT_SCHEMA, "INVALID_EXT_INPUT_SCHEMA", "invalid envelope schema");
        need(isExtDigest(env.unitId) && isExtDigest(env.sourceSha256) && isExtDigest(env.cardDigest), "INVALID_EXT_INPUT_DIGEST", "invalid digest");
        need(typeof env.kind === "string" && (EXT_PAYLOAD_KINDS as readonly string[]).includes(env.kind), "INVALID_EXT_INPUT_UNIT", "invalid kind");
        need(unitSet.has(env.unitId) && !seen.has(env.unitId) && env.cardDigest === man.cardDigest, "INVALID_EXT_INPUT_MANIFEST", "manifest mismatch");
        seen.add(env.unitId);
        const unit = Object.freeze({ schema: EXT_INPUT_SCHEMA, unitId: env.unitId, kind: env.kind as ExtUnitKind, sourceSha256: env.sourceSha256,
          cardDigest: env.cardDigest, payload: validatePayload(env.kind as ExtUnitKind, env.payload, checkOpts) } satisfies ExtInputUnit);
        if (resolve) verifySource(unit, resolve);
        units.push(unit);
      } catch (err) { refusals.push(toRefusal(idx + 1, err)); }
    }
    return refusals.length > 0 ? Object.freeze({ ok: false, refusals: Object.freeze(refusals) })
      : Object.freeze({ ok: true, units: Object.freeze(units), diagnosticOnly: man.diagnosticOnly });
  } catch (err) { return Object.freeze({ ok: false, refusals: Object.freeze([toRefusal(0, err)]) }); }
}
