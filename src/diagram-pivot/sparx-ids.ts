// engram.sparx-bridge/0.1 — the identifier law (lot SH2: plan section SH2 and
// section 2, erratum E1, and the frozen binding key of erratum-metadata-hover-r3 §E2).
//
// A tool identifier binding is keyed by the quadruple
// (dialect, tool, extender, sourceId) and lives only in the sealed `CodecState`
// — never in a shipped artefact. Uniqueness is on the quadruple, so two tools
// or two extenders may bind the same source id string to one pivot item
// without collision. A rename changes the label only, so it changes no binding
// and no state byte. A regenerated identifier fails closed with
// `codec-binding-conflict`: within one (dialect, tool, extender) group a pivot
// item already bound to another source id is never rebound, and one quadruple
// is never remapped to another pivot item. A foreign identifier with no binding
// and no state is refused `codec-binding-missing`, because a binding has
// nowhere to live.
//
// A deterministically derived identifier is exempt from the binding
// requirement (plan section 0): it is recomputed from its refs on every pass,
// and only that recomputation — never a stored binding — is trusted. It is
// accepted with no state, creates no binding and stores nothing. When the
// recomputed value differs from the value presented, the exemption ends at that
// identifier and the foreign path decides, so loosening the comparison can
// never turn a foreign identifier into a stateless one.
//
// The duplicate-identifier law of plan section 2 is applied by every
// identifier, derived or not (erratum E1: derivation proves recomputability,
// not uniqueness), and it is applied inside the resolver, not only beside it:
// D1, D3, D4 and D6 refuse before any binding is read, D2 resolves its single
// model occurrence once, and D5 creates no binding and no pivot item. One
// diagnostic `codec-duplicate-id` carries every location of the identifier;
// only D2 binds. That code is not in the port's closed table (codes.ts, lot E1)
// and this lot does not edit that table, so the diagnostic carries its own
// shape in sparx-ids-dup.ts and an admission lot maps it when it registers it.
// The refusal of this module therefore admits either shape.
//
// A codec binds its own dialect only (erratum r2.1 E2: oef names Open Exchange
// 3.1, xmi names XMI 2.5.1), so an identifier of the other dialect never
// reaches a state, and neither dialect is silently coerced into the other.
//
// Bindings ride in the state body's recordBindings map — the port's own
// foreign-id to record-ref map, and the only closed state field where two
// foreign ids may reach one record. The occurrence ledger cannot carry the
// two-tools case, because it pairs one live key per foreign id. A sparx state
// has one profile: this lot opens and seals through SH1's `openSparxState` and
// `sealSparxState`, so a state it binds reopens through SH1 unchanged, and a
// state SH1 sealed opens here.
import { sha256Hex, tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import type { CodecDiagnostic, CodecState } from "./port.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { SPARX_DESCRIPTORS } from "./sparx-descriptors.js";
import { openSparxState, sealSparxState } from "./sparx-state.js";
import type { StateExpect } from "./state.js";
import { bindingGroup, groupByIdentifiers, isRefusal, readIdentifiers, sparxBindingKey, verdictOf } from "./sparx-ids-dup.js";
import type { SparxBindingDialect, SparxBindingRef, SparxDuplicate, SparxIdentifier } from "./sparx-ids-dup.js";

export { SPARX_BINDING_DIALECTS, SPARX_ID_PARTS, checkDuplicateIds, sparxBindingKey } from "./sparx-ids-dup.js";
export type {
  SparxBindingDialect, SparxBindingRef, SparxDupRefusal, SparxDupResult, SparxDupVerdict,
  SparxDuplicate, SparxIdLocation, SparxIdPart, SparxIdentifier,
} from "./sparx-ids-dup.js";

/** The one dialect each sparx codec binds (erratum r2.1 E2: the declared targets). */
const DIALECT_OF_CODEC: Readonly<Record<string, SparxBindingDialect>> = Object.freeze({ oef: "exchange-3.1", xmi: "xmi-2.5.1" });

/** One presented identifier's outcome; `unbound` is D5, which creates no pivot item. */
export type SparxIdOutcome = { readonly key: string; readonly pivotKey: string; readonly binding: "created" | "reused" | "derived" | "unbound" };
export interface SparxIdRequest { readonly expect: StateExpect; readonly prior?: CodecState; readonly presented: readonly SparxIdentifier[] }
/** A refusal carries the port's codes or the duplicate code this lot owns. */
export type SparxIdRefused = { readonly status: "refused"; readonly diagnostics: readonly (CodecDiagnostic | SparxDuplicate)[] };
export type SparxIdResult = { readonly status: "ok"; readonly state: CodecState; readonly outcomes: readonly SparxIdOutcome[]; readonly created: number; readonly reused: number; readonly derived: number } | SparxIdRefused;

/** The identifier a codec derives from refs: the same refs give the same value on every pass. */
export function deriveSourceId(dialect: SparxBindingDialect, refs: readonly string[]): string {
  const canonical = tryCanonicalBytes([dialect, ...refs]);
  return canonical === null ? "" : sha256Hex(canonical).slice(0, 32);
}

function unverified(code: "codec-binding-missing" | "codec-binding-conflict", message: string): CodecDiagnostic {
  return { kind: "unverified", code, message, path: "presented" };
}
/** True when a bound quadruple of another source id already reaches this pivot item. */
function regenerated(bindings: Readonly<Record<string, string>>, ref: SparxBindingRef, pivotKey: string): boolean {
  const group = bindingGroup(ref);
  return Object.entries(bindings).some(([key, bound]) => bound === pivotKey && key !== sparxBindingKey(ref) && key.startsWith(group));
}

/**
 * Resolves presented identifiers against the bindings of `prior` and seals the
 * merged bindings. The duplicate law of section 2 runs first, unchanged from
 * `checkDuplicateIds`, so no binding is read for a refused identifier. A derived
 * identifier that recomputes byte-identically is exempt and writes nothing;
 * every other one needs the prior state, and is then bound, reused, or refused.
 */
export function resolveSparxIds(request: SparxIdRequest): SparxIdResult {
  if (!isRecord(request)) return refuse([invalid("request", "an identifier request is an object")]);
  const presented = readIdentifiers(request.presented, "presented");
  if ("status" in presented) return presented;
  const expect = request.expect;
  if (!isRecord(expect) || !SPARX_DESCRIPTORS.some(({ id }) => id === expect.codec)) return refuse([invalid("expect.codec", "expect.codec is oef or xmi")]);
  const dialect = DIALECT_OF_CODEC[expect.codec];
  const wrongDialect = presented.read.flatMap((item, index) => item.ref.dialect === dialect ? []
    : [invalid(`presented[${index}].ref.dialect`, `${String(expect.codec)} binds ${String(dialect)} identifiers only`)]);
  if (wrongDialect.length > 0) return refuse(wrongDialect);
  const groups = [...groupByIdentifiers(presented.read)].map(([key, group]) => [key, group, verdictOf(key, group, "presented")] as const);
  const faults: SparxDuplicate[] = [];
  for (const [, , verdict] of groups) if (isRefusal(verdict)) faults.push(verdict.diagnostic);
  if (faults.length > 0) return { status: "refused", diagnostics: faults };
  const prior = request.prior;
  const opened = prior === undefined ? undefined : openSparxState(prior, expect);
  if (opened !== undefined && opened.status !== "ok") return opened;
  const body = opened?.body;
  const bindings: Record<string, string> = { ...(body?.recordBindings ?? {}) };
  const outcomes: SparxIdOutcome[] = [];
  const diagnostics: CodecDiagnostic[] = [];
  let created = 0, reused = 0, derived = 0;
  for (const [key, group, verdict] of groups) {
    const located = verdict.row === "D2" ? group.find((one) => one.location.part === "model") : group[0];
    if (located === undefined) continue;
    const item = located.item;
    const sourceId = item.ref.sourceId;
    const record = (binding: SparxIdOutcome["binding"]): void => { outcomes.push({ key, pivotKey: item.pivotKey, binding }) };
    const fail = (code: "codec-binding-missing" | "codec-binding-conflict", message: string): void => { diagnostics.push(unverified(code, message)) };
    if (verdict.row === "D5") { record("unbound"); continue }
    if (item.derivedFrom !== undefined && deriveSourceId(item.ref.dialect, item.derivedFrom) === sourceId) { record("derived"); derived += 1; continue }
    if (prior === undefined) { fail("codec-binding-missing", `identifier ${sourceId} has no binding and no state`); continue }
    const bound = bindings[key];
    if (bound === item.pivotKey) { record("reused"); reused += 1; continue }
    if (bound !== undefined) { fail("codec-binding-conflict", `identifier ${sourceId} is already bound to another pivot item`); continue }
    if (regenerated(bindings, item.ref, item.pivotKey)) { fail("codec-binding-conflict", `identifier ${sourceId} was regenerated outside the binding lineage`); continue }
    bindings[key] = item.pivotKey;
    record("created");
    created += 1;
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  const sealed = sealSparxState({ codec: expect.codec, version: expect.version, bindings: body?.bindings ?? [], baselines: body?.baselines ?? [], recordBindings: bindings });
  if (sealed.status !== "ok") return sealed;
  return { status: "ok", state: sealed.state, outcomes, created, reused, derived };
}
