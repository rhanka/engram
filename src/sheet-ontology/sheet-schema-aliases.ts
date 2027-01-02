// P3 §1/§4: the Sheet schema/view selector alias instance. The baseline semantic pair {1,1} and both
// native view selectors "1"/"2" are historical spellings, each resolved to its canonical restricted
// version and bound to the exact digest `diagram-schemas.ts` declares — never a recomputed preimage,
// only rendered in the §1 alias grammar (`sha256:` + the bare 64-hex `Digest` the guardian holds).
// Resolution takes the selector alone, so the Sheet `format` marker never selects the row grammar.
import {
  DIAGRAM_PRESENTATION_PIN_0_1_0, DIAGRAM_SCHEMAS_0XY, DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_SEMANTIC_SCHEMA_0_2_0,
  DIAGRAM_VIEW_SCHEMA, DIAGRAM_VIEW_SCHEMA_V2, DIAGRAM_VIEW_SCHEMA_0_3_0, resolveViewSchemaVersion0xy, type GovernedSchema,
} from "../ontology-guardian/diagram-schemas.js";
import { isEngram0xyVersion } from "./format-version.js";
import { assertUniqueVersionCoordinates } from "./exact-version-ledger.js";
import { buildAliases, type AliasBinding, type AliasCandidate, type AliasEntry, type AliasIdentity, type AliasPorts, type AliasRegistry, type AliasResolution } from "./version-aliases.js";

export const SHEET_SCHEMA_FAMILY = "engram.sheet-diagram";
/** The two families a Sheet actually carries: the marker's semantic pair, the view header's native spelling. */
export type SheetSelectorFamily = "semantic" | "view";
export type SheetSelectorResolution = AliasResolution;
/** One selector as read: its family, the exact source spelling kept verbatim, plus the canonical spelling and digest when the source carries them. */
export interface SheetSelector { readonly family: SheetSelectorFamily; readonly spelling: string; readonly canonical?: string; readonly digest?: string }

/** §1 identity grammar: the guardian `Digest` is bare 64-hex, the registry wants `sha256:`+hex, so the source digest is rendered, never recomputed. */
const SHA256_PREFIX = "sha256:", BARE_HEX = /^[0-9a-f]{64}$/;
/** Total by design: a governed constant that is not bare hex travels verbatim, so the closed build refuses it instead of this module throwing. */
const registryDigest = (digest: string): string => (BARE_HEX.test(digest) ? `${SHA256_PREFIX}${digest}` : digest);
/** The payload behind either spelling, so the governed bare hex and the registry's `sha256:`+hex name the same schema. */
const digestPayload = (digest: string): string => (digest.startsWith(SHA256_PREFIX) ? digest.slice(SHA256_PREFIX.length) : digest);
/** §1 identity: the exact `$id`, digest and validator of one governed source schema. */
const identityOf = (schema: GovernedSchema): AliasIdentity => ({ original: String((schema.schema as { $id?: unknown }).$id), digest: registryDigest(schema.digest), validatorId: `${schema.pin.id}/${schema.pin.version}` });
/** An absent digest has nothing to mismatch; a present one must name the binding's own source schema, in either spelling. */
const digestAgrees = (candidate: unknown, binding: string | undefined): boolean =>
  candidate === undefined || (typeof candidate === "string" && (binding === undefined || digestPayload(candidate) === digestPayload(binding)));
const ENTRIES: readonly AliasEntry[] = Object.freeze([
  { family: SHEET_SCHEMA_FAMILY, namespace: "semantic", tuple: [1, 1], target: "0.1.0", identity: identityOf(DIAGRAM_SEMANTIC_SCHEMA) },
  { family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "1", target: "0.1.0", identity: identityOf(DIAGRAM_VIEW_SCHEMA) },
  { family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "2", target: "0.2.0", identity: identityOf(DIAGRAM_VIEW_SCHEMA_V2) },
]);
/** §1 ports: the family's historical grammar first; the embedded digest is exact but spelling-agnostic — exported so a caller never substitutes a permissive stub. */
const GRAMMAR: Readonly<Record<string, RegExp>> = Object.freeze({ semantic: /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/, view: /^[12]$/ });
export const SHEET_SCHEMA_PORTS: AliasPorts = Object.freeze({
  checkGrammar: (candidate: AliasCandidate) => (GRAMMAR[String(candidate.namespace)] ?? /$^/).test(candidate.legacy ?? ""),
  verifyPin: (candidate: AliasCandidate, binding: AliasBinding) => digestAgrees(candidate.digest, binding.digest),
});
/** A static table that failed to build resolves nothing: the module stays throw-free (§1 build is closed). */
const NO_ALIASES: AliasRegistry = { bindings: Object.freeze([]), resolve: () => ({ ok: false, code: "unknown-alias" }), with: (entries) => buildAliases(entries) };
const registryOf = (entries: readonly AliasEntry[]): AliasRegistry => { const built = buildAliases(entries); return built.ok ? built.registry : NO_ALIASES; };
/** The immutable published instance (§1); a canonical coordinate is its own key, never a shadowing entry. */
export const SHEET_SCHEMA_ALIASES: AliasRegistry = registryOf(ENTRIES);
assertUniqueVersionCoordinates([
  ...ENTRIES.map((entry) => ({
    namespace: entry.namespace!, family: SHEET_SCHEMA_FAMILY, version: entry.target, schemaDigest: entry.identity!.digest,
  })),
  ...([["semantic", DIAGRAM_SEMANTIC_SCHEMA_0_2_0], ["view", DIAGRAM_VIEW_SCHEMA_0_3_0]] as const).map(([namespace, schema]) => ({
    namespace, family: SHEET_SCHEMA_FAMILY, version: schema.pin.version, schemaDigest: registryDigest(schema.digest),
  })),
  ...DIAGRAM_SCHEMAS_0XY.map(({ pin, digest }) => ({
    namespace: "engram", family: pin.id, version: pin.version, schemaDigest: digest,
  })),
  {
    namespace: "engram", family: DIAGRAM_PRESENTATION_PIN_0_1_0.id,
    version: DIAGRAM_PRESENTATION_PIN_0_1_0.version, contentDigest: DIAGRAM_PRESENTATION_PIN_0_1_0.contentDigest,
  },
].map((row) => ({ ...row, owner: "engram" })));

/**
 * §1 order: family slot, historical grammar, embedded digest. The candidate carries the legacy spelling
 * and the digest only — a candidate tuple restates the binding's SOURCE tuple, so the canonical target
 * never travels as one. An already canonical spelling is its own coordinate; a canonical target restated
 * beside the source is no key either, it only has to name the coordinate the source resolves to.
 */
export function resolveSheetSelector(selector: SheetSelector): SheetSelectorResolution {
  // An empty spelling is no entry's key (§1 texts are non-empty), so it names nothing instead of a malformed candidate.
  if (selector.spelling === "") return { ok: false, code: "unknown-alias" };
  const own = SHEET_SCHEMA_ALIASES.bindings.find((b) => b.namespace === selector.family && b.version === selector.spelling);
  const resolved: SheetSelectorResolution = own === undefined
    ? SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: selector.family, legacy: selector.spelling, ...(selector.digest === undefined ? {} : { digest: selector.digest }) }, SHEET_SCHEMA_PORTS)
    : digestAgrees(selector.digest, own.digest) ? { ...own, ok: true, spelling: selector.spelling } : { ok: false, code: "pin-mismatch" };
  return resolved.ok && selector.canonical !== undefined && selector.canonical !== resolved.coordinate ? { ok: false, code: "conflicting-fields" } : resolved;
}

/** Exact selection of a current schema within its Sheet role. */
export function resolveSheetSchema0xy(selector: SheetSelector): GovernedSchema | undefined {
  if (selector === null || typeof selector !== "object") return undefined;
  try {
    const { family, spelling, canonical, digest } = selector;
    if (!isEngram0xyVersion(spelling) || (canonical !== undefined && canonical !== spelling)) return undefined;
    const schema = family === "semantic" ? DIAGRAM_SEMANTIC_SCHEMA_0_2_0
      : family === "view" ? resolveViewSchemaVersion0xy(spelling) : undefined;
    return schema?.pin.version === spelling && digestAgrees(digest, schema.digest) ? schema : undefined;
  } catch {
    return undefined;
  }
}
