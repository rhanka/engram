// P3 §1/§4: the Sheet schema/view selector alias instance. The baseline semantic pair {1,1} and both
// native view selectors "1"/"2" are historical spellings, each resolved to its canonical restricted
// version and bound to the exact digest `diagram-schemas.ts` declares — never a recomputed preimage.
// Resolution takes the selector alone, so the Sheet `format` marker never selects the row grammar.
import { DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_VIEW_SCHEMA, DIAGRAM_VIEW_SCHEMA_V2, type GovernedSchema } from "../ontology-guardian/diagram-schemas.js";
import { parseFormatVersion } from "./format-version.js";
import { buildAliases, type AliasBinding, type AliasCandidate, type AliasEntry, type AliasIdentity, type AliasPorts, type AliasRegistry, type AliasResolution } from "./version-aliases.js";

export const SHEET_SCHEMA_FAMILY = "engram.sheet-diagram";
/** The two families a Sheet actually carries: the marker's semantic pair, the view header's native spelling. */
export type SheetSelectorFamily = "semantic" | "view";
export type SheetSelectorResolution = AliasResolution;
/** One selector as read: its family, the exact source spelling kept verbatim, plus the canonical spelling and digest when the source carries them. */
export interface SheetSelector { readonly family: SheetSelectorFamily; readonly spelling: string; readonly canonical?: string; readonly digest?: string }

/** §1 identity: the exact `$id`, digest and validator of one governed source schema. */
const identityOf = (schema: GovernedSchema): AliasIdentity => ({ original: String((schema.schema as { $id?: unknown }).$id), digest: schema.digest, validatorId: `${schema.pin.id}/${schema.pin.version}` });
const ENTRIES: readonly AliasEntry[] = Object.freeze([
  { family: SHEET_SCHEMA_FAMILY, namespace: "semantic", tuple: [1, 1], target: "0.1.0", identity: identityOf(DIAGRAM_SEMANTIC_SCHEMA) },
  { family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "1", target: "0.1.0", identity: identityOf(DIAGRAM_VIEW_SCHEMA) },
  { family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "2", target: "0.2.0", identity: identityOf(DIAGRAM_VIEW_SCHEMA_V2) },
]);
/** §1 ports: the family's historical grammar first; an absent digest has nothing to mismatch, a present one is exact — exported so a caller never substitutes a permissive stub. */
const GRAMMAR: Readonly<Record<string, RegExp>> = Object.freeze({ semantic: /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/, view: /^[12]$/ });
export const SHEET_SCHEMA_PORTS: AliasPorts = Object.freeze({
  checkGrammar: (candidate: AliasCandidate) => (GRAMMAR[String(candidate.namespace)] ?? /$^/).test(candidate.legacy ?? ""),
  verifyPin: (candidate: AliasCandidate, binding: AliasBinding) => candidate.digest === undefined || candidate.digest === binding.digest,
});
/** A static table that failed to build resolves nothing: the module stays throw-free (§1 build is closed). */
const NO_ALIASES: AliasRegistry = { bindings: Object.freeze([]), resolve: () => ({ ok: false, code: "unknown-alias" }), with: (entries) => buildAliases(entries) };
const registryOf = (entries: readonly AliasEntry[]): AliasRegistry => { const built = buildAliases(entries); return built.ok ? built.registry : NO_ALIASES; };
/** The immutable published instance (§1); a canonical coordinate is its own key, never a shadowing entry. */
export const SHEET_SCHEMA_ALIASES: AliasRegistry = registryOf(ENTRIES);

/** §1 order: family slot, historical grammar, embedded digest. An already canonical spelling is its own coordinate. */
export function resolveSheetSelector(selector: SheetSelector): SheetSelectorResolution {
  const parsed = selector.canonical === undefined ? undefined : parseFormatVersion(selector.canonical);
  if (parsed !== undefined && !parsed.ok) return { ok: false, code: "unknown-alias" };
  const tuple = parsed === undefined || !parsed.ok ? undefined : parsed.tuple;
  const candidate: AliasCandidate = { family: SHEET_SCHEMA_FAMILY, namespace: selector.family, legacy: selector.spelling,
    ...(tuple === undefined ? {} : { tuple }), ...(selector.digest === undefined ? {} : { digest: selector.digest }) };
  const own = parseFormatVersion(selector.spelling).ok ? SHEET_SCHEMA_ALIASES.bindings.find((b) => b.namespace === selector.family && b.version === selector.spelling) : undefined;
  if (own === undefined) return SHEET_SCHEMA_ALIASES.resolve(candidate, SHEET_SCHEMA_PORTS);
  if (selector.canonical !== undefined && selector.canonical !== own.version) return { ok: false, code: "conflicting-fields" };
  return selector.digest !== undefined && selector.digest !== own.digest ? { ok: false, code: "pin-mismatch" } : { ...own, ok: true, spelling: selector.spelling };
}
