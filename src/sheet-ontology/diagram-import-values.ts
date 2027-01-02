// S7a stages 4–5 (SPEC_EVOL r3.2.1 §1.1–§1.3, §3.1, §3.2, §3.4 #18–#26, §5#5 D-11):
// marker validation, primary and secondary resolution, the recomputed `nativeStatus` that drives the
// `metamodelPolicy` gate, and one typed record through the S5 codecs with the RFC 6901 cell path
// threaded. Imports the merged S1–S6 helpers; never the reverse.
import { isEngram0xyVersion } from "./format-version.js";
import type { NativeAttributeSchema } from "../ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import { isRecord } from "./metamodel-rows.js";
import { attributeSchemasOf, decodeAttributes, decodeEndpoints, isReservedRoleName, roleSchemasOf } from "./value-codec.js";
import { toPointer } from "./diagram-export-guards.js";
import { fwdSlash } from "../comment-safe.js";
import { diffMetamodelAgainstNative, type MetamodelGapReport } from "./metamodel-diff.js";
import { resolveSheetSelector } from "./sheet-schema-aliases.js";
import type { DecodedRow, Mk, StageResult } from "./diagram-import-rows.js";
import type { DiagramTabMeta, MetamodelLifecycle, MetamodelNativeStatus, MetamodelPolicy, MetamodelResolver, NativeProfilePin, ProfileMap, ResolvedMetamodel, SheetDiagnostic } from "./types.js";

const MM = /^[a-z][a-z0-9-]{0,39}$/, HEX = /^[0-9a-f]{64}$/, DOC_ID = /^document:[A-Za-z0-9._:/-]+$/, PROF_REF = /^[a-z][a-z0-9-]{0,39}@[0-9]+$/;
const VIEW_KINDS = new Set(["component", "logical", "deployment"]), LANGS = new Set(["fr", "en"]);
/** §2.2: the complete lifecycle -> status table B-20 restores; digest drift (`modified`) is checked first. */
const LIFECYCLE_STATUS: Readonly<Record<MetamodelLifecycle, MetamodelNativeStatus>> = { published: "native", draft: "native-draft", deprecated: "native-superseded", superseded: "native-superseded" };
/** §3.1 (conductor ruling 10/12, B-20): every status a FOUND pin keeps — `refuse-non-native` accepts all three. */
const NATIVE_STATUSES: ReadonlySet<MetamodelNativeStatus> = new Set(["native", "native-draft", "native-superseded"]);
/** §3.3: the head the merged export keeps per typed bucket, so re-export reproduces the cell bytes. */
const HEADS: Readonly<Record<string, readonly string[]>> = { entity: ["profile", "type", "attributes"], port: ["attributes", "direction", "name", "owner", "profile", "type"] };
const nonNegInt = (v: unknown): boolean => typeof v === "number" && Number.isInteger(v) && v >= 0;
/** §1/§4 P3: the marker's semantic pair is a historical selector — the §1.2 integer guard first, then only the alias registry admits it. */
const semanticSelectorOk = (sv: Record<string, unknown>): boolean => nonNegInt(sv["major"]) && nonNegInt(sv["minor"]) && resolveSheetSelector({ family: "semantic", spelling: `${String(sv["major"])}.${String(sv["minor"])}` }).ok;
/** §3.2: one RFC 6901 path segment, `/` and `~` escaped so a key never splits the pointer. */
export const escSeg = (s: string): string => s.split("~").join("~0").split(fwdSlash()).join("~1");
/** §3.2: a `/`-shaped pointer whose segments are already unescaped, emitted with each escaped once. */
export const ptr = (...segs: string[]): string => segs.map((s) => `/${escSeg(s)}`).join("");

/** §3.3: deterministic nested key order, the export's expected head first, then UTF-16 ascending. */
export function orderTree(value: unknown, first: readonly string[] = []): unknown {
  const sort = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  if (Array.isArray(value)) return value.map((v) => orderTree(v));
  if (!isRecord(value)) return value;
  const keys = Object.keys(value), head = first.filter((k) => keys.includes(k));
  return Object.fromEntries([...head, ...keys.filter((k) => !head.includes(k)).sort(sort)].map((k) => [k, orderTree(value[k])]));
}

/** §6 A1/§1.2: the closed marker key set — every key outside it leaves the legacy contract, so an r3.3-only
 * field is refused here instead of being silently dropped. */
export const MARKER_KEYS: ReadonlySet<string> = new Set([
  "format", "documentId", "schemaVersion", "revision", "metamodel", "ref", "contentDigest", "profileRefs",
  "extraMetamodels", "viewKind", "subjectRepos", "language", "ruleSheetPin", "semanticSourceTab",
  "viewSchemaVersion", "title", "shortTitle", "description",
]);

/** §4 Stage 5 step 1: the marker mapping, every malformed §1.2 field refused (`#3`, `#18`). */
export function readMarker(row: DecodedRow, mk: Mk, format = "engram.sheet-diagram/1", current = false): StageResult<DiagramTabMeta> {
  const raw = row.value, found: (readonly [string, string])[] = [];
  const field = (path: string, subject: string): SheetDiagnostic => mk("sheet-meta-field-invalid", subject, `marker ${path} leaves the §1.2 contract (#18)`, path, row.row);
  const fmt = raw["format"];
  if (fmt !== format) return { ok: false, diagnostics: [mk("sheet-format-unsupported", String(fmt), `unknown diagram format ${String(fmt)} (#3)`, "/format", row.row)] };
  const docId = String(raw["documentId"]), mm = String(raw["metamodel"]), ref = String(raw["ref"]), pair = `${mm}|${ref}`;
  const need = (bad: boolean, path: string, subject = docId): void => { if (bad) found.push([path, subject] as const); };
  const strings = (k: string): boolean => raw[k] === undefined || typeof raw[k] === "string", arrays = (k: string): boolean => raw[k] === undefined || (Array.isArray(raw[k]) && (raw[k] as readonly unknown[]).every((x) => typeof x === "string"));
  const sv = raw["schemaVersion"], pin = raw["ruleSheetPin"], extra = raw["extraMetamodels"], kind = raw["viewKind"], lang = raw["language"], refs = raw["profileRefs"] as readonly string[] | undefined;
  need(typeof raw["documentId"] !== "string" || !DOC_ID.test(docId) || docId.length > 200, "/documentId");
  need(current ? sv !== "0.2.0" : !isRecord(sv) || !semanticSelectorOk(sv), "/schemaVersion");
  need(!Number.isInteger(raw["revision"]) || (raw["revision"] as number) < 0, "/revision");
  need(typeof raw["metamodel"] !== "string" || !MM.test(mm), "/metamodel", pair);
  need(typeof raw["ref"] !== "string" || ref === "", "/ref", pair);
  need(raw["contentDigest"] !== undefined && (typeof raw["contentDigest"] !== "string" || !HEX.test(raw["contentDigest"])), "/contentDigest", pair);
  need(kind !== undefined && (typeof kind !== "string" || !VIEW_KINDS.has(kind)), "/viewKind");
  need(lang !== undefined && (typeof lang !== "string" || !LANGS.has(lang)), "/language");
  need(refs !== undefined && (!arrays("profileRefs") || !refs!.every((p) => current ? isEngram0xyVersion(p.split("@")[1]) && MM.test(p.split("@")[0]!) && p.split("@").length === 2 : PROF_REF.test(p))), "/profileRefs");
  need(raw["subjectRepos"] !== undefined && !arrays("subjectRepos"), "/subjectRepos");
  for (const k of ["title", "shortTitle", "description", "semanticSourceTab"]) need(!strings(k), `/${k}`);
  need(pin !== undefined && (!isRecord(pin) || typeof pin["id"] !== "string" || pin["id"] === "" || typeof pin["version"] !== "string" || pin["version"] === ""
    || (current && !isEngram0xyVersion(pin["version"])) || typeof pin["contentDigest"] !== "string" || !HEX.test(pin["contentDigest"])), "/ruleSheetPin");
  need(extra !== undefined && (!Array.isArray(extra) || !(extra as readonly unknown[]).every((p) => isRecord(p) && typeof p["metamodel"] === "string" && MM.test(p["metamodel"])
    && typeof p["ref"] === "string" && p["ref"] !== "" && (p["contentDigest"] === undefined || (typeof p["contentDigest"] === "string" && HEX.test(p["contentDigest"]))))), "/extraMetamodels");
  for (const k of Object.keys(raw)) need(!MARKER_KEYS.has(k), `/${k}`, k);
  return found.length > 0 ? { ok: false, diagnostics: found.map(([path, subject]) => field(path, subject)) } : { ok: true, value: raw as unknown as DiagramTabMeta };
}

/** M-9: a primary refusal keeps the verdict the resolved row actually carries (status recomputed, gap report when modified). */
export type PrimaryResult = StageResult<ResolvedMetamodel> & { readonly verdict?: { readonly metamodelStatus: MetamodelNativeStatus; readonly gapReport?: MetamodelGapReport } };

/** §4 Stage 5 steps 2–4: primary resolution, `profileRefs` consistency and the `#19..#21` refusals. */
export function resolvePrimary(meta: DiagramTabMeta, resolver: MetamodelResolver, mk: Mk, at = 2): PrimaryResult {
  const subject = `${meta.metamodel}|${meta.ref}`, found = resolver.resolve(meta.metamodel, meta.ref);
  if (found === null) return { ok: false, diagnostics: [mk("sheet-metamodel-unresolved", subject, "the declared primary metamodel does not resolve in _engram_metamodels (#19)", "/metamodel", at)] };
  const verdictOf = (r: ResolvedMetamodel) => { const s = nativeStatusOf(r, resolver.listPins()); return { metamodelStatus: s, ...(s === "modified" ? { gapReport: diffMetamodelAgainstNative(r, resolver.listPins()) } : {}) }; };
  if (found.projection === null || found.nativeStatus === "invalid") return { ok: false, verdict: { metamodelStatus: "invalid" }, diagnostics: [mk("sheet-metamodel-invalid", subject, "the primary metamodel row is invalid (#20)", "/metamodel", at)] };
  const head = (meta.profileRefs ?? [])[0] ?? found.profileId;
  if (head !== found.profileId) return { ok: false, verdict: verdictOf(found), diagnostics: [mk("sheet-meta-field-invalid", String(head), "profileRefs[0] must name the resolved primary profile (#18)", "/profileRefs", at)] };
  if (meta.contentDigest !== undefined && meta.contentDigest !== found.contentDigest) return { ok: false, verdict: verdictOf(found), diagnostics: [mk("sheet-metamodel-digest-mismatch", subject, "declared contentDigest differs from the resolved digest (#21)", "/contentDigest", at)] };
  return { ok: true, value: found };
}

/**
 * §1.2 Stage 5: `extraMetamodels` pins, then every remaining `profileRefs` entry resolved through
 * `resolveByProfileId` iff unique. `0` or `>1` candidates refuse `sheet-metamodel-unresolved`.
 */
export function resolveSecondaries(meta: DiagramTabMeta, primary: ResolvedMetamodel, resolver: MetamodelResolver, policy: MetamodelPolicy, at: number, mk: Mk): StageResult<ProfileMap> {
  const profiles = new Map<string, ResolvedMetamodel>(), refuse = (code: "sheet-metamodel-unresolved" | "sheet-metamodel-invalid" | "sheet-metamodel-digest-mismatch" | "sheet-meta-field-invalid", subject: string, message: string, path: string): StageResult<ProfileMap> => ({ ok: false, diagnostics: [mk(code, subject, message, path, at)] });
  profiles.set(primary.profileId, primary);
  for (const pin of meta.extraMetamodels ?? []) {
    const subject = `${pin.metamodel}|${pin.ref}`, res = resolver.resolve(pin.metamodel, pin.ref);
    if (res === null) return refuse("sheet-metamodel-unresolved", subject, `extraMetamodels pin ${subject} does not resolve (#19)`, "/extraMetamodels");
    if (res.projection === null || res.nativeStatus === "invalid") return refuse("sheet-metamodel-invalid", subject, `pinned metamodel ${subject} resolves invalid (#20)`, "/extraMetamodels");
    if ((pin.contentDigest !== undefined && pin.contentDigest !== res.contentDigest) || policyRefuses(nativeStatusOf(res, resolver.listPins()), policy)) return refuse("sheet-metamodel-digest-mismatch", subject, `pinned metamodel ${subject} is refused (#21)`, "/extraMetamodels");
    // B-13: one binding per profile id (conductor ruling 09/12) — a pin agreeing with `profileRefs` and the bound row dedupes, any other rebind refuses.
    if (meta.profileRefs !== undefined && !meta.profileRefs.includes(res.profileId)) return refuse("sheet-meta-field-invalid", res.profileId, `extraMetamodels pin ${subject} resolves to ${res.profileId}, which the declared profileRefs do not name (#18)`, "/extraMetamodels");
    const bound = profiles.get(res.profileId);
    if (bound !== undefined && (bound.metamodel !== res.metamodel || bound.ref !== res.ref || bound.contentDigest !== res.contentDigest)) return refuse("sheet-meta-field-invalid", res.profileId, `conflicting metamodel pins for profile ${res.profileId}: ${bound.metamodel}|${bound.ref} is already bound, pin ${subject} refuses (#18)`, "/extraMetamodels");
    if (bound === undefined) profiles.set(res.profileId, res);
  }
  for (const profId of (meta.profileRefs ?? [primary.profileId]).slice(1)) {
    if (profiles.has(profId)) continue;
    const cands = resolver.resolveByProfileId(profId), res = cands.length === 1 ? cands[0]! : null;
    if (res === null) return refuse("sheet-metamodel-unresolved", profId, `secondary profile ${profId} is absent or ambiguous and carries no pin (#19)`, "/profileRefs");
    if (res.projection === null || res.nativeStatus === "invalid") return refuse("sheet-metamodel-invalid", `${res.metamodel}|${res.ref}`, `secondary metamodel ${profId} resolves invalid (#20)`, "/profileRefs");
    if (policyRefuses(nativeStatusOf(res, resolver.listPins()), policy)) return refuse("sheet-metamodel-digest-mismatch", `${res.metamodel}|${res.ref}`, `secondary metamodel ${profId} is refused (#21)`, "/profileRefs");
    profiles.set(profId, res);
  }
  return { ok: true, value: profiles };
}

/**
 * §2.2(stage 5)/§4: the status the refusal reports, recomputed at the refusal so it never depends on
 * whatever advisory `native_status` cell the sheet carried. `invalid` first; then digest drift
 * (`modified`) beats the label, else the §2.2 complete lifecycle table: `published` -> `native`,
 * `draft` -> `native-draft`, `deprecated`/`superseded` -> `native-superseded`. A row with no pin
 * keeps the resolver's classification, since §2.2 derives `custom-*` from a declared `baseRef`.
 */
export function nativeStatusOf(primary: ResolvedMetamodel, pins: readonly NativeProfilePin[] = []): MetamodelNativeStatus {
  if (primary.nativeStatus === "invalid") return "invalid";
  const pin = primary.pin ?? pins.find((p) => p.metamodel === primary.metamodel && p.ref === primary.ref) ?? null;
  if (pin === null) return primary.nativeStatus;
  return pin.contentDigest !== primary.contentDigest ? "modified" : LIFECYCLE_STATUS[pin.lifecycle];
}

/**
 * §4 Stage 5 `[DECISION D-16]`: `refuse-modified` by default; `invalid` refuses under every policy, and
 * `refuse-non-native` refuses only what no pin backs (`modified`, `custom-*`), never a found native pin.
 */
export function policyRefuses(status: MetamodelNativeStatus, policy: MetamodelPolicy): boolean {
  if (status === "invalid") return true;
  if (policy === "allow") return false;
  return policy === "refuse-non-native" ? !NATIVE_STATUSES.has(status) : status === "modified";
}

/** §3.2 stage 6: one typed record through the S5 codecs, the RFC 6901 cell path threaded (S5 FIX3). */
export function decodeTyped(row: DecodedRow, bucket: string, primary: ResolvedMetamodel, resolver: MetamodelResolver, profiles: ProfileMap, defs: Readonly<Record<string, unknown>>, source: Record<string, unknown>, mk: Mk): StageResult<DecodedRow> {
  // M-5: explicit bucket-to-map names — `/entities/...`, never the naive `${bucket}s` plural.
  const mapName = bucket === "entity" ? "entities" : bucket === "relation" ? "relations" : "ports";
  const subject = `${row.type}|${row.key}`, root = ptr(mapName, bucket === "port" ? row.key.slice(5) : row.key), attrs = row.value["attributes"] ?? {};
  const codec = (message: string, path: string): SheetDiagnostic => mk("sheet-attribute-codec-error", subject, message, path, row.row);
  if (!isRecord(attrs)) return { ok: false, diagnostics: [codec("attributes must be a mapping (§1.3)", ptr(mapName, bucket === "port" ? row.key.slice(5) : row.key, "attributes"))] };
  // §1.2: a record's `profile` must be one the tab resolved; there is no silent fallback to the primary.
  const profile = typeof row.value["profile"] === "string" ? (row.value["profile"] as string) : primary.profileId;
  if (!profiles.has(profile)) return { ok: false, diagnostics: [codec(`profile ${profile} is not resolved by this tab (§1.2)`, `${root}/profile`)] };
  const proj: DiagramProfileProjection | null = profiles.get(profile)?.projection ?? null;
  const pool = (bucket === "entity" ? proj?.entityTypes : bucket === "relation" ? proj?.relationTypes : proj?.portTypes) ?? [];
  const item = (pool as readonly unknown[]).find((x) => isRecord(x) && x["id"] === row.value["type"]) ?? (bucket === "entity" ? defs[String(row.value["type"])] : undefined);
  const struct = (id: string): readonly NativeAttributeSchema[] | null => {
    if (isRecord(defs[id])) return attributeSchemasOf(defs[id]);
    const hit = ([...profiles.values()].flatMap((m) => (m.projection?.entityTypes ?? []) as readonly unknown[])).find((x) => isRecord(x) && x["id"] === id);
    return isRecord(hit) ? attributeSchemasOf(hit) : null;
  };
  // S5 FIX3: the codec has always been handed a root; S7 threads the real cell path so a refusal
  // names the attribute instead of the bare `attributes` head.
  const decoded = decodeAttributes(attrs, isRecord(item) ? attributeSchemasOf(item) : [], struct);
  if (!decoded.ok) return { ok: false, diagnostics: [codec(decoded.message, `${root}/attributes${decoded.path}`)] };
  const roles = bucket === "relation" ? decodeEndpoints(source, roleSchemasOf(item), root) : null;
  if (roles !== null && !roles.ok) return { ok: false, diagnostics: [codec(roles.message, roles.path)] };
  // §3.2: every endpoint names a `document.entities` map key. The sheet allows forward references across
  // rows, so the target is checked against the finished entity set in `crossCheck` (stage 7).
  // §3.2: the native record always carries `endpoints` (the sheet may hold either form); `checkSemanticShape`
  // requires that list, so the shorthand roles never reach the bundle.
  // §3.2: only a non-reserved role name is consumed as shorthand; `profile`/`type`/`attributes` stay structural (`type` is the record's own).
  const consumed = roles?.ok === true ? new Set(roles.value.map((e) => e.role).filter((r) => !isReservedRoleName(r))) : new Set<string>();
  const rest = Object.fromEntries(Object.entries(row.value).filter(([k]) => !["id", "attributes", "endpoints"].includes(k) && !consumed.has(k)));
  const head = HEADS[bucket] ?? ["profile", "type", "endpoints", "attributes"];
  const body = { id: bucket === "port" ? row.key.slice(5) : row.key, ...rest, profile, ...(roles?.ok === true ? { endpoints: roles.value.map((e) => ({ role: e.role, target: e.target })) } : {}), attributes: decoded.value };
  return { ok: true, value: { ...row, value: orderTree(body, ["id", ...head]) as Record<string, unknown> } };
}
