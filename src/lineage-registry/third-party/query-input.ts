import type { MetamodelVersion, Sha256Digest } from "../../metamodel-contracts.js";
import { TEMPLATE_ID_RE, compareSemVer, isExactSemVer, isSha256Digest, parseSemVer } from "../../metamodel/validate-common.js";
import type { AdmissionFamily } from "../../ontology-guardian/admission.js";
import { canonicalBytes, digestOfPreimage } from "../../ontology-guardian/canonical.js";
import type { Pin } from "../../ontology-guardian/types.js";
import { isRecord } from "../../profile-validate.js";
import type { LineageRegistryRecord, LineageRegistryStore } from "../ports.js";
import { Refused, SYNTAX, VISIBILITY_RE, snapshot, unknownKey, type Code } from "./admit-input.js";
import type { PublisherCharterStorePort } from "./charter.js";
import { THIRD_PARTY_MAX_COMPOSITION_TARGETS } from "./composition.js";
import { THIRD_PARTY_CATALOG_DEFAULT_LIMIT, THIRD_PARTY_CATALOG_MAX_LIMIT, type AnyLineageId, type CatalogViewerContext, type LineageSummary, type TemplateLifecycleState, type ThirdPartyCompositionPin, type ThirdPartyMetamodelVersion, type ThirdPartyProfileRole, type ThirdPartyVisibility } from "./contracts.js";
import type { ThirdPartyDiagnostic } from "./diagnostics.js";
import { isBuiltinLineageId, isThirdPartyLineageGrammarId } from "./identity.js";
import { THIRD_PARTY_LIFECYCLE_TRANSITIONS, isNonBlank } from "./lifecycle.js";
import type { ThirdPartyLineageRecord } from "./row.js";
import type { ThirdPartyLineageStore } from "./store.js";

/* The contracts of the catalogue port (§6), the reading of its inputs, and its pages. The queries are in `query.ts`. */

/** The registries the catalogue reads. Both re-validate every row they list (§6); neither is ever written to here. */
export interface CrossLineageCatalogPorts {
  readonly thirdParty: Pick<ThirdPartyLineageStore, "listTemplates">;
  readonly builtins: Pick<LineageRegistryStore, "listTemplates">;
  readonly charterStore: PublisherCharterStorePort;
}
export interface CatalogTemplateKey { readonly lineage: AnyLineageId; readonly templateId: string; readonly templateVersion: string }
export interface CatalogTemplateSummary extends CatalogTemplateKey, Pick<LineageSummary, "kind" | "owner" | "family"> {
  /** `null` for a built-in or delegated lineage, which has no charter. */
  readonly publisherId: string | null;
  readonly profileRole: ThirdPartyProfileRole;
  readonly visibility: ThirdPartyVisibility;
  readonly lifecycle: TemplateLifecycleState;
  readonly metamodelVersion: MetamodelVersion | ThirdPartyMetamodelVersion;
  readonly templateDigestSha256: Sha256Digest;
  /** Here and in `supersededBy`, `null` also stands for a version of the stream that the viewer may not see. */
  readonly parentPin: Pin | null;
  readonly supersededBy: Pin | null;
  /** `null` for a pin to a version that is not registered, or that the viewer may not see: nothing tells which, nor its alias. */
  readonly composedLineagePins: readonly (ThirdPartyCompositionPin | null)[];
}
export interface CatalogRefusal { readonly ok: false; readonly status: "not-found" | "refused-metamodel-invalid" | "refused-integrity-mismatch"; readonly diagnostics: readonly ThirdPartyDiagnostic[] }
export type CatalogListResult<T> = CatalogRefusal | { readonly ok: true; readonly status: "ok"; readonly items: readonly T[]; readonly nextCursor: string | null };
/** `record` is `null` when the bytes and digests of the version state a pin its summary withholds, be it composed, parent or successor: they cannot be redacted. */
export type CatalogResolveResult = CatalogRefusal | { readonly ok: true; readonly status: "found"; readonly record: LineageRegistryRecord | ThirdPartyLineageRecord | null };
/** One node, its `key` and `template` both `null`, stands for every pinned version that is not registered or that the viewer may not see. */
export interface DependencyNode { readonly key: CatalogTemplateKey | null; readonly depth: number; readonly template: CatalogTemplateSummary | null }
/** Always from the importer to the version it pins, whatever the direction asked. All but `from` is `null` for a pin the viewer may not follow. */
export interface DependencyEdge { readonly from: CatalogTemplateKey; readonly to: CatalogTemplateKey | null; readonly importAlias: string | null; readonly templateDigestSha256: Sha256Digest | null }
/** `truncated`: `maxDepth`, or the bound of 1024 reached versions, left edges out. */
export type DependencyGraphResult = CatalogRefusal | { readonly ok: true; readonly status: "ok"; readonly nodes: readonly DependencyNode[]; readonly edges: readonly DependencyEdge[]; readonly truncated: boolean };

export interface CatalogPaging { readonly cursor?: string; readonly limit?: number }
export interface ListLineagesFilter extends CatalogPaging { readonly includeBuiltin?: boolean; readonly includeThirdParty?: boolean; readonly publisherId?: string; readonly family?: AdmissionFamily }
/** Without `lifecycles`, every state but retired and revoked; `includeRetired` and `includeRevoked` add theirs either way. */
export interface ListCatalogTemplatesFilter extends CatalogPaging { readonly lineage?: AnyLineageId; readonly templateId?: string; readonly publisherId?: string; readonly profileRole?: ThirdPartyProfileRole; readonly lifecycles?: readonly TemplateLifecycleState[]; readonly includeRetired?: boolean; readonly includeRevoked?: boolean }
export type CatalogBridgeTarget = CatalogPaging & Pick<CatalogTemplateKey, "lineage"> & Partial<CatalogTemplateKey>;
export type CatalogLookup = CatalogTemplateKey & { readonly templateDigestSha256?: Sha256Digest };
export type DependencyGraphQuery = CatalogTemplateKey & { readonly direction: "imports" | "dependents" | "both"; readonly maxDepth?: number };

/** Read-only, zero-load catalogue over every lineage (§6). No method throws or rejects. */
export interface CrossLineageCatalogQueryPort {
  /** Four fixed lineages, and each third-party lineage holding a version the viewer sees; `templateCount` counts distinct template ids. */
  listLineages(filter?: ListLineagesFilter, viewer?: CatalogViewerContext): Promise<CatalogListResult<LineageSummary>>;
  listTemplates(filter?: ListCatalogTemplatesFilter, viewer?: CatalogViewerContext): Promise<CatalogListResult<CatalogTemplateSummary>>;
  resolveTemplateVersion(lookup: CatalogLookup, viewer?: CatalogViewerContext): Promise<CatalogResolveResult>;
  /** Bridges pinning the target, in any lifecycle state. */
  listBridgesFor(target: CatalogBridgeTarget, viewer?: CatalogViewerContext): Promise<CatalogListResult<CatalogTemplateSummary>>;
  getDependencyGraph(query: DependencyGraphQuery, viewer?: CatalogViewerContext): Promise<DependencyGraphResult>;
}

const FAMILIES: readonly unknown[] = ["DIA", "MECH", "D2D", "ENG", "TRK", "H2A", "HRN", "RPK", "MEM", "EXT"] satisfies AdmissionFamily[];
const isBoolean = (value: unknown): boolean => typeof value === "boolean";
const within = (value: unknown, most: number): boolean => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= most;
/** What each input member must be, and the code that refuses it. */
const RULES: Readonly<Record<string, readonly [(value: unknown) => boolean, string, Code?]>> = {
  lineage: [(value) => isBuiltinLineageId(value) || isThirdPartyLineageGrammarId(value), "must be a built-in or third-party lineage", "MM_TP_LINEAGE_INVALID_SYNTAX"],
  templateId: [(value) => typeof value === "string" && TEMPLATE_ID_RE.test(value), "must be a template id", "MM_IDENTITY_MISSING_REQUIRED"],
  templateVersion: [isExactSemVer, "must be an exact version, never a range or latest", "MM_VERSION_NOT_EXACT_SEMVER"],
  templateDigestSha256: [isSha256Digest, "must be a sha256 digest", "MM_COMPOSE_INVALID_DIGEST"],
  publisherId: [isNonBlank, "must be a publisher id"],
  family: [(value) => FAMILIES.includes(value), "must be an admission family"],
  profileRole: [(value) => value === "domain" || value === "bridge", "must be domain or bridge"],
  lifecycles: [(value) => Array.isArray(value) && value.every((state) => typeof state === "string" && Object.hasOwn(THIRD_PARTY_LIFECYCLE_TRANSITIONS, state)), "must list lifecycle states"],
  includeRetired: [isBoolean, "must be a boolean"], includeRevoked: [isBoolean, "must be a boolean"], includeBuiltin: [isBoolean, "must be a boolean"], includeThirdParty: [isBoolean, "must be a boolean"],
  direction: [(value) => value === "imports" || value === "dependents" || value === "both", "must be imports, dependents or both"],
  maxDepth: [(value) => within(value, THIRD_PARTY_MAX_COMPOSITION_TARGETS), `must be an integer within 1..${THIRD_PARTY_MAX_COMPOSITION_TARGETS}`],
  viewerTenant: [(value) => typeof value === "string" && VISIBILITY_RE.test(`private:${value}`), "must be a tenant id"],
  cursor: [(value) => typeof value === "string", "must be a cursor this catalogue gave", "MM_TP_CATALOG_CURSOR_INVALID"],
  limit: [(value) => within(value, THIRD_PARTY_CATALOG_MAX_LIMIT), `must be an integer within 1..${THIRD_PARTY_CATALOG_MAX_LIMIT}`, "MM_TP_CATALOG_LIMIT_EXCEEDED"],
};
export const KEY = ["lineage", "templateId", "templateVersion"] as const;
export const PAGING = ["cursor", "limit"] as const;

/** One bounded frozen copy of a closed plain input. The paging members keep the path §9 gives them. */
export function readInput<T>(raw: T, root: string, required: readonly string[], optional: readonly string[]): T {
  const value = snapshot(raw, root, 0, { size: 0 });
  if (!isRecord(value)) throw new Refused(SYNTAX, root, "must be a plain object");
  const stray = unknownKey(value, [...required, ...optional]);
  if (stray !== undefined) throw new Refused(SYNTAX, `${root}.${stray}`, "is outside the closed schema");
  for (const name of [...required, ...optional]) {
    const [fits, message, code = SYNTAX] = RULES[name]!;
    if (value[name] === undefined ? required.includes(name) : !fits(value[name])) throw new Refused(code, `${name === "cursor" || name === "limit" ? "filter" : root}.${name}`, message);
  }
  return value as T;
}

export const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** Lineage, then template, then version by SemVer precedence: the order of both registries (`byKey`). A withheld key comes last. */
export const compareKeys = (a: CatalogTemplateKey | null, b: CatalogTemplateKey | null): number => a === null || b === null ? Number(a === null) - Number(b === null) :
  order(a.lineage, b.lineage) || order(a.templateId, b.templateId) || compareSemVer(parseSemVer(a.templateVersion)!, parseSemVer(b.templateVersion)!) || order(a.templateVersion, b.templateVersion);
export const keyOf = ({ lineage, templateId, templateVersion }: CatalogTemplateKey): CatalogTemplateKey => Object.freeze({ lineage, templateId, templateVersion });
export const refOf = (key: CatalogTemplateKey | null): string => (key === null ? "" : `${key.lineage}:${key.templateId}@${key.templateVersion}`);

/** The page after `cursor`: a position in the key order bound to the method, the filter and the viewer, so it survives a row leaving the listing. */
export function pageOf<T>(method: string, viewer: CatalogViewerContext, { cursor, limit = THIRD_PARTY_CATALOG_DEFAULT_LIMIT, ...filter }: CatalogPaging & { readonly lifecycles?: readonly string[] }, items: readonly T[], position: (item: T) => CatalogTemplateKey): CatalogListResult<T> {
  const lifecycles = filter.lifecycles && [...new Set(filter.lifecycles)].sort();
  const binding = digestOfPreimage(JSON.parse(JSON.stringify({ method, viewer, filter: { ...filter, lifecycles } })));
  const encode = (key: CatalogTemplateKey): string => Buffer.from(canonicalBytes([binding, key.lineage, key.templateId, key.templateVersion]), "utf8").toString("base64url");
  const decode = (text: string): CatalogTemplateKey => {
    try {
      const [, lineage, templateId, templateVersion] = JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as [string, AnyLineageId, string, string];
      const key = { lineage, templateId, templateVersion };
      if (typeof lineage === "string" && typeof templateId === "string" && isExactSemVer(templateVersion) && encode(key) === text) return key;
    } catch { /* No cursor: refused below. */ }
    throw new Refused("MM_TP_CATALOG_CURSOR_INVALID", "filter.cursor", "is malformed, or was given for another query, filter or viewer");
  };
  const after = cursor === undefined ? null : decode(cursor);
  const left = after === null ? items : items.filter((item) => compareKeys(position(item), after) > 0);
  const page = Object.freeze(left.slice(0, limit));
  return Object.freeze({ ok: true, status: "ok", items: page, nextCursor: left.length > page.length ? encode(position(page.at(-1)!)) : null });
}
