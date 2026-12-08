// S7a stages 4–5 (SPEC_EVOL r3.2.1 §1.1–§1.3, §3.1, §3.2, §3.4 #18–#26, §5#5 D-11):
// marker validation, primary resolution, the recomputed `nativeStatus` that drives the
// `metamodelPolicy` gate, and one typed record through the S5 codecs with the RFC 6901 cell
// path threaded. Imports the merged S1–S6 helpers; never the reverse.
import type { NativeAttributeSchema } from "../ontology-guardian/diagram-native-types.js";
import type { DiagramProfileProjection } from "../ontology-guardian/digests.js";
import { isRecord } from "./metamodel-rows.js";
import { attributeSchemasOf, decodeAttributes, decodeEndpoints, forbiddenNumericSpelling, roleSchemasOf } from "./value-codec.js";
import { toPointer } from "./diagram-export-guards.js";
import type { DecodedRow, Mk, StageResult } from "./diagram-import-rows.js";
import type { DiagramTabMeta, MetamodelNativeStatus, MetamodelPolicy, MetamodelResolver, ResolvedMetamodel, SheetDiagnostic } from "./types.js";

const MM = /^[a-z][a-z0-9-]{0,39}$/, HEX = /^[0-9a-f]{64}$/, DOC_ID = /^document:[A-Za-z0-9._:/-]+$/;
const VIEW_KINDS = new Set(["component", "logical", "deployment"]), LANGS = new Set(["fr", "en"]);
/** §3.3: the head the merged export keeps per typed bucket, so re-export reproduces the cell bytes. */
const HEADS: Readonly<Record<string, readonly string[]>> = { entity: ["profile", "type", "attributes"], port: ["attributes", "direction", "name", "owner", "profile", "type"] };

/** §3.3: deterministic nested key order, the export's expected head first, then UTF-16 ascending. */
export function orderTree(value: unknown, first: readonly string[] = []): unknown {
  const sort = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  if (Array.isArray(value)) return value.map((v) => orderTree(v));
  if (!isRecord(value)) return value;
  const keys = Object.keys(value), head = first.filter((k) => keys.includes(k));
  return Object.fromEntries([...head, ...keys.filter((k) => !head.includes(k)).sort(sort)].map((k) => [k, orderTree(value[k])]));
}

/** §4 Stage 5 step 1: the marker mapping, every malformed §1.2 field refused (`#3`, `#18`). */
export function readMarker(row: DecodedRow, mk: Mk): StageResult<DiagramTabMeta> {
  const raw = row.value, found: (readonly [string, string])[] = [];
  const field = (path: string, subject: string): SheetDiagnostic => mk("sheet-meta-field-invalid", subject, `marker ${path} leaves the §1.2 contract (#18)`, path, row.row);
  const fmt = raw["format"];
  if (fmt !== "engram.sheet-diagram/1") return { ok: false, diagnostics: [mk("sheet-format-unsupported", String(fmt), `unknown diagram format ${String(fmt)} (#3)`, "/format", row.row)] };
  const docId = String(raw["documentId"]), mm = String(raw["metamodel"]), ref = String(raw["ref"]), pair = `${mm}|${ref}`;
  const need = (bad: boolean, path: string, subject = docId): void => { if (bad) found.push([path, subject] as const); };
  const strings = (k: string): boolean => raw[k] === undefined || typeof raw[k] === "string", arrays = (k: string): boolean => raw[k] === undefined || (Array.isArray(raw[k]) && (raw[k] as readonly unknown[]).every((x) => typeof x === "string"));
  const sv = raw["schemaVersion"], pin = raw["ruleSheetPin"], extra = raw["extraMetamodels"], kind = raw["viewKind"], lang = raw["language"];
  need(typeof raw["documentId"] !== "string" || !DOC_ID.test(docId) || docId.length > 200, "/documentId");
  need(!isRecord(sv) || typeof sv["major"] !== "number" || typeof sv["minor"] !== "number", "/schemaVersion");
  need(!Number.isInteger(raw["revision"]) || (raw["revision"] as number) < 0, "/revision");
  need(!MM.test(mm), "/metamodel", pair);
  need(typeof raw["ref"] !== "string" || ref === "", "/ref", pair);
  need(raw["contentDigest"] !== undefined && (typeof raw["contentDigest"] !== "string" || !HEX.test(raw["contentDigest"])), "/contentDigest", pair);
  need(kind !== undefined && !VIEW_KINDS.has(String(kind)), "/viewKind");
  need(lang !== undefined && !LANGS.has(String(lang)), "/language");
  for (const k of ["profileRefs", "subjectRepos"]) need(!arrays(k), `/${k}`);
  for (const k of ["title", "shortTitle", "description", "semanticSourceTab"]) need(!strings(k), `/${k}`);
  need(pin !== undefined && (!isRecord(pin) || ["id", "version", "contentDigest"].some((k) => typeof (pin as Record<string, unknown>)[k] !== "string")), "/ruleSheetPin");
  need(extra !== undefined && (!Array.isArray(extra) || !(extra as readonly unknown[]).every((p) => isRecord(p) && typeof p["metamodel"] === "string" && MM.test(p["metamodel"])
    && typeof p["ref"] === "string" && p["ref"] !== "" && (p["contentDigest"] === undefined || (typeof p["contentDigest"] === "string" && HEX.test(p["contentDigest"]))))), "/extraMetamodels");
  return found.length > 0 ? { ok: false, diagnostics: found.map(([path, subject]) => field(path, subject)) } : { ok: true, value: raw as unknown as DiagramTabMeta };
}

/** §4 Stage 5 steps 2–4: primary resolution, `profileRefs` consistency and the `#19..#21` refusals. */
export function resolvePrimary(meta: DiagramTabMeta, resolver: MetamodelResolver, mk: Mk): StageResult<ResolvedMetamodel> {
  const subject = `${meta.metamodel}|${meta.ref}`, found = resolver.resolve(meta.metamodel, meta.ref);
  if (found === null) return { ok: false, diagnostics: [mk("sheet-metamodel-unresolved", subject, "the declared primary metamodel does not resolve in _engram_metamodels (#19)", "/metamodel")] };
  if (found.projection === null || found.nativeStatus === "invalid") return { ok: false, diagnostics: [mk("sheet-metamodel-invalid", subject, "the primary metamodel row is invalid (#20)", "/metamodel")] };
  const head = (meta.profileRefs ?? [])[0] ?? found.profileId;
  if (head !== found.profileId) return { ok: false, diagnostics: [mk("sheet-meta-field-invalid", String(head), "profileRefs[0] must name the resolved primary profile (#18)", "/profileRefs")] };
  if (meta.contentDigest !== undefined && meta.contentDigest !== found.contentDigest) return { ok: false, diagnostics: [mk("sheet-metamodel-digest-mismatch", subject, "declared contentDigest differs from the resolved digest (#21)", "/contentDigest")] };
  return { ok: true, value: found };
}

/**
 * §2.2(stage 5)/§4: the status the refusal reports, recomputed at the refusal so it never depends on
 * whatever advisory `native_status` cell the sheet carried. `invalid` first; then the §2.2 major
 * label: a ref matching an official `(metamodel, ref)` pin is `native` when its digest agrees and
 * `modified` when it moved (again and again whatever a caller handed in); a row with no pin keeps
 * the resolver's classification, since §2.2 derives `custom-*` from a declared `baseRef` the sheet
 * alone cannot see.
 */
export function nativeStatusOf(primary: ResolvedMetamodel): MetamodelNativeStatus {
  if (primary.nativeStatus === "invalid" || primary.nativeStatus === "modified") return primary.nativeStatus;
  const pin = primary.pin;
  // §2.2: a row with no official `(metamodel, ref)` pin keeps the resolver's own reading — `custom-*` is
  // derived from the declared `baseRef`, which the sheet alone cannot see.
  if (pin === null) return primary.nativeStatus;
  return pin.contentDigest === primary.contentDigest ? "native" : "modified";
}

/** §4 Stage 5 `[DECISION D-16]`: `refuse-modified` by default; `invalid` refuses under every policy. */
export function policyRefuses(status: MetamodelNativeStatus, policy: MetamodelPolicy): boolean {
  if (status === "invalid") return true;
  if (policy === "allow") return false;
  const custom = status === "custom-derived" || status === "custom-unlinked";
  return policy === "refuse-non-native" ? status === "modified" || custom : status === "modified";
}

/** §3.4 #22: `forbiddenNumericSpelling` rewrapped so the RFC 6901 path names the offending attribute. */
function spelling(value: Record<string, unknown>, root: string, mk: Mk, row: DecodedRow): SheetDiagnostic | null {
  const hit = forbiddenNumericSpelling(JSON.stringify(value));
  if (hit === null) return null;
  const attrs = isRecord(value["attributes"]) ? value["attributes"] : {}, at = Object.keys(attrs).find((k) => JSON.stringify(attrs[k]).includes(hit));
  return mk("sheet-attribute-codec-error", `${row.type}|${row.key}`, `numeric spelling ${hit} is refused (§3.3)`, toPointer(`${root}/attributes${at === undefined ? "" : `/${at}`}`), row.row);
}

/** §3.2 stage 6: one typed record through the S5 codecs, the RFC 6901 cell path threaded (S5 FIX3). */
export function decodeTyped(row: DecodedRow, bucket: string, primary: ResolvedMetamodel, resolver: MetamodelResolver, defs: Readonly<Record<string, unknown>>, source: Record<string, unknown>, mk: Mk): StageResult<DecodedRow> {
  const subject = `${row.type}|${row.key}`, root = `${row.type}s/${row.key}`, attrs = row.value["attributes"] ?? {};
  const codec = (message: string, path: string): SheetDiagnostic => mk("sheet-attribute-codec-error", subject, message, toPointer(path), row.row);
  if (!isRecord(attrs)) return { ok: false, diagnostics: [codec("attributes must be a mapping (§1.3)", `${root}/attributes`)] };
  const forbidden = spelling(row.value, root, mk, row);
  if (forbidden !== null) return { ok: false, diagnostics: [forbidden] };
  const profile = typeof row.value["profile"] === "string" ? (row.value["profile"] as string) : primary.profileId;
  const proj: DiagramProfileProjection | null = resolver.resolveByProfileId(profile)[0]?.projection ?? primary.projection;
  const pool = (bucket === "entity" ? proj?.entityTypes : bucket === "relation" ? proj?.relationTypes : proj?.portTypes) ?? [];
  const item = (pool as readonly unknown[]).find((x) => isRecord(x) && x["id"] === row.value["type"]) ?? (bucket === "entity" ? defs[String(row.value["type"])] : undefined);
  const struct = (id: string): readonly NativeAttributeSchema[] | null => {
    if (isRecord(defs[id])) return attributeSchemasOf(defs[id]);
    const hit = ((proj?.entityTypes ?? []) as readonly unknown[]).find((x) => isRecord(x) && x["id"] === id);
    return isRecord(hit) ? attributeSchemasOf(hit) : null;
  };
  // S5 FIX3: the codec has always been handed a root; S7 threads the real cell path so a refusal
  // names the attribute instead of the bare `attributes` head.
  const decoded = decodeAttributes(attrs, isRecord(item) ? attributeSchemasOf(item) : [], struct);
  if (!decoded.ok) return { ok: false, diagnostics: [codec(decoded.message, `${root}/attributes${decoded.path}`)] };
  const roles = bucket === "relation" ? decodeEndpoints(source, roleSchemasOf(item), root) : null;
  if (roles !== null && !roles.ok) return { ok: false, diagnostics: [codec(roles.message, roles.path)] };
  // §3.2: every endpoint names an `entity:*` map key. The sheet allows forward references across rows,
  // so the target is checked by name here and against the entity set in `crossCheck` (stage 7).
  const dangling = roles?.ok === true ? roles.value.find((e) => !e.target.startsWith("entity:")) : undefined;
  if (dangling !== undefined) return { ok: false, diagnostics: [codec(`endpoint ${dangling.role} names ${dangling.target}, not an entity:* key (§3.2)`, `${root}/${dangling.role}`)] };
  // §3.2: the native record always carries `endpoints` (the sheet may hold either form); `checkSemanticShape`
  // requires that list, so the shorthand roles never reach the bundle.
  const rest = Object.fromEntries(Object.entries(row.value).filter(([k]) => !["id", "attributes", "endpoints"].includes(k) && !(roles?.ok === true && roles.value.some((e) => e.role === k))));
  const head = HEADS[bucket] ?? ["profile", "type", "endpoints", "attributes"];
  const body = { id: bucket === "port" ? row.key.slice(5) : row.key, ...rest, profile, ...(roles?.ok === true ? { endpoints: roles.value.map((e) => ({ role: e.role, target: e.target })) } : {}), attributes: decoded.value };
  return { ok: true, value: { ...row, value: orderTree(body, ["id", ...head]) as Record<string, unknown> } };
}
