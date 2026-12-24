import type { AdmissionFamily } from "../../ontology-guardian/admission.js";
import { LINEAGE_SOLE_AUTHOR_PROVIDER, type LineageRegistryRecord } from "../ports.js";
import type { Pin } from "../../ontology-guardian/types.js";
import { IntegrityRefused, Refused, diag } from "./admit-input.js";
import { resolvePublisherCharter } from "./charter.js";
import { THIRD_PARTY_MAX_COMPOSITION_TARGETS } from "./composition.js";
import type { AnyLineageId, BuiltinLineageId, CatalogViewerContext, LineageSummary, TemplateLifecycleState, ThirdPartyCompositionPin } from "./contracts.js";
import { BUILTIN_LINEAGE_IDS, isBuiltinLineageId } from "./identity.js";
import { KEY, PAGING, compareKeys, keyOf, order, pageOf, readInput, refOf, type CatalogRefusal, type CatalogTemplateKey, type CatalogTemplateSummary, type CrossLineageCatalogPorts, type CrossLineageCatalogQueryPort, type DependencyEdge, type DependencyNode } from "./query-input.js";
import type { ThirdPartyLineageRecord } from "./row.js";

export type * from "./query-input.js";

/** As the registry holds it: every pin is stated. */
type FullSummary = CatalogTemplateSummary & { readonly composedLineagePins: readonly ThirdPartyCompositionPin[] };
type AnyRecord = LineageRegistryRecord | ThirdPartyLineageRecord;
/** As the viewer may read it: `record` is `null` when it states a pin that `summary` withholds. */
type Item = { readonly summary: CatalogTemplateSummary; readonly record: AnyRecord | null };
type FullItem = { readonly summary: FullSummary; readonly record: AnyRecord };
class Missing extends Refused {
  constructor(path: string) { super("MM_COMPOSE_TARGET_NOT_REGISTERED", path, "names no registered version"); }
}

/** Families of the fixed lineages (Spec 0 §2.1). */
const BUILTIN_FAMILY: Readonly<Record<BuiltinLineageId, AdmissionFamily>> = { archi: "DIA", engram: "ENG", track: "TRK", h2a: "H2A" };

function describe(lineage: AnyLineageId): Pick<CatalogTemplateSummary, "kind" | "owner" | "publisherId" | "family"> {
  if (isBuiltinLineageId(lineage)) return { kind: lineage === "track" || lineage === "h2a" ? "delegated" : "builtin", owner: LINEAGE_SOLE_AUTHOR_PROVIDER[lineage], publisherId: null, family: BUILTIN_FAMILY[lineage] };
  const publisherId = lineage.split(".")[1]!;
  return { kind: "third-party", owner: publisherId, publisherId, family: "EXT" };
}

function itemOf(record: AnyRecord): FullItem {
  const row = "row" in record ? record.row : { ...record, profileRole: (record.document as { profile_role?: unknown } | null)?.profile_role === "bridge" ? "bridge" as const : "domain" as const, visibility: "public" as const, lifecycle: "published" as const, supersededBy: null };
  const { profileRole, visibility, lifecycle, metamodelVersion, templateDigestSha256, parentPin, supersededBy = null, composedLineagePins } = row;
  return { record, summary: Object.freeze({ ...keyOf(row), ...describe(row.lineage), profileRole, visibility, lifecycle, metamodelVersion, templateDigestSha256, parentPin, supersededBy, composedLineagePins }) };
}

/**
 * The item without what it states of versions outside `known`. Unregistered or hidden, the answer is the same. Whether the record
 * is withheld is settled here, against the full summary: once redacted, a `null` parent or successor no longer tells none from hidden.
 */
function redact({ summary, record }: FullItem, known: ReadonlySet<string>): Item {
  const inStream = (pin: Pin | null): Pin | null => (pin !== null && known.has(refOf({ lineage: summary.lineage, templateId: pin.id, templateVersion: pin.version })) ? pin : null);
  const composedLineagePins = Object.freeze(summary.composedLineagePins.map((pin) => (known.has(refOf(pin)) ? pin : null)));
  const [parentPin, supersededBy] = [inStream(summary.parentPin), inStream(summary.supersededBy)];
  const withheld = parentPin !== summary.parentPin || supersededBy !== summary.supersededBy || composedLineagePins.includes(null);
  return { summary: Object.freeze({ ...summary, parentPin, supersededBy, composedLineagePins }), record: withheld ? null : record };
}

/** Reads the input when called. A refusal names what the caller sent, or `registry` alone when a registry fails. */
async function answer<T>(run: () => Promise<T>): Promise<T | CatalogRefusal> {
  try {
    return await run();
  } catch (error) {
    const known = error instanceof Refused ? error : new IntegrityRefused("registry", "the catalogue cannot be answered");
    const status = known instanceof Missing ? "not-found" : known instanceof IntegrityRefused ? "refused-integrity-mismatch" : "refused-metamodel-invalid";
    return Object.freeze({ ok: false, status, diagnostics: Object.freeze([diag(known.code, known.path, known.message)]) });
  }
}
const readViewer = (viewer: CatalogViewerContext): CatalogViewerContext => readInput(viewer, "viewer", [], ["viewerTenant"]);

/**
 * The catalogue over both registries. What a viewer may not see is dropped before any query is evaluated, so counts, pages,
 * graphs and refusals are those of a registry without it. What a visible row states of it is withheld as well (§4.8).
 */
export function createCrossLineageCatalog(ports: CrossLineageCatalogPorts): CrossLineageCatalogQueryPort {
  /** The visible versions in key order. A failing registry is answered neutrally: its diagnostics may name a private row. */
  const load = async ({ viewerTenant }: CatalogViewerContext): Promise<readonly Item[]> => {
    const listed = await Promise.all([ports.builtins.listTemplates(), ports.thirdParty.listTemplates()]).catch(() => []);
    const all = listed.flatMap((result): FullItem[] => { if (!result.ok) throw new IntegrityRefused("registry", "a registry refuses its own rows"); return result.records.map(itemOf); });
    const digests = new Map(all.map(({ summary }) => [refOf(summary), summary.templateDigestSha256]));
    const diverges = (pin: ThirdPartyCompositionPin): boolean => (digests.get(refOf(pin)) ?? pin.templateDigestSha256) !== pin.templateDigestSha256;
    if (listed.length === 0 || all.some(({ summary }) => summary.composedLineagePins.some(diverges))) throw new IntegrityRefused("registry", "the registries do not answer, or disagree on a pinned version");
    const visible = all.filter(({ summary: { visibility } }) => visibility === "public" || (viewerTenant !== undefined && visibility === `private:${viewerTenant}`));
    const known = new Set(visible.map(({ summary }) => refOf(summary)));
    return visible.map((item) => redact(item, known)).sort((a, b) => compareKeys(a.summary, b.summary));
  };
  const find = (items: readonly Item[], key: CatalogTemplateKey, root: string): Item => {
    const item = items.find(({ summary }) => refOf(summary) === refOf(key));
    if (item === undefined) throw new Missing(root);
    return item;
  };

  return Object.freeze<CrossLineageCatalogQueryPort>({
    listLineages: (raw = {}, rawViewer = {}) => answer(async () => {
      const [filter, viewer] = [readInput(raw, "filter", [], ["includeBuiltin", "includeThirdParty", "publisherId", "family", ...PAGING]), readViewer(rawViewer)];
      const templates = new Map<AnyLineageId, Set<string>>(BUILTIN_LINEAGE_IDS.map((lineage) => [lineage, new Set()]));
      for (const { summary } of await load(viewer)) templates.set(summary.lineage, (templates.get(summary.lineage) ?? new Set()).add(summary.templateId));
      const summaries = [...templates].sort(([a], [b]) => order(a, b)).flatMap(([lineage, ids]): LineageSummary[] => {
        const { publisherId, ...described } = describe(lineage);
        const included = isBuiltinLineageId(lineage) ? filter.includeBuiltin : filter.includeThirdParty;
        if (included === false || (filter.publisherId ?? publisherId) !== publisherId || (filter.family ?? described.family) !== described.family) return [];
        const charter = isBuiltinLineageId(lineage) ? null : resolvePublisherCharter(ports.charterStore, lineage);
        return [Object.freeze({ lineage, ...described, ...(charter?.ok ? { charterStatus: charter.charter.status } : {}), templateCount: ids.size })];
      });
      return pageOf("listLineages", viewer, filter, summaries, ({ lineage }) => ({ lineage, templateId: "", templateVersion: "0.0.0" }));
    }),
    listTemplates: (raw = {}, rawViewer = {}) => answer(async () => {
      const [filter, viewer] = [readInput(raw, "filter", [], ["lineage", "templateId", "publisherId", "profileRole", "lifecycles", "includeRetired", "includeRevoked", ...PAGING]), readViewer(rawViewer)];
      const shown = (state: TemplateLifecycleState): boolean => (state === "retired" && filter.includeRetired === true) || (state === "revoked" && filter.includeRevoked === true)
        || (filter.lifecycles === undefined ? state !== "retired" && state !== "revoked" : filter.lifecycles.includes(state));
      const fits = (summary: CatalogTemplateSummary): boolean => shown(summary.lifecycle) && (["lineage", "templateId", "publisherId", "profileRole"] as const).every((name) => filter[name] === undefined || filter[name] === summary[name]);
      return pageOf("listTemplates", viewer, filter, (await load(viewer)).map(({ summary }) => summary).filter(fits), (summary) => summary);
    }),
    resolveTemplateVersion: (raw, rawViewer = {}) => answer(async () => {
      const [lookup, viewer] = [readInput(raw, "lookup", KEY, ["templateDigestSha256"]), readViewer(rawViewer)];
      const { record, summary } = find(await load(viewer), lookup, "lookup");
      if ((lookup.templateDigestSha256 ?? summary.templateDigestSha256) !== summary.templateDigestSha256) throw new IntegrityRefused("lookup.templateDigestSha256", "is not the digest of the registered version");
      return Object.freeze({ ok: true as const, status: "found" as const, record });
    }),
    listBridgesFor: (raw, rawViewer = {}) => answer(async () => {
      const [target, viewer] = [readInput(raw, "target", ["lineage"], ["templateId", "templateVersion", ...PAGING]), readViewer(rawViewer)];
      const pins = (pin: ThirdPartyCompositionPin | null): boolean => pin !== null && KEY.every((name) => target[name] === undefined || target[name] === pin[name]);
      const bridges = (await load(viewer)).map(({ summary }) => summary).filter((summary) => summary.profileRole === "bridge" && summary.composedLineagePins.some(pins));
      return pageOf("listBridgesFor", viewer, target, bridges, (summary) => summary);
    }),
    getDependencyGraph: (raw, rawViewer = {}) => answer(async () => {
      const [query, viewer] = [readInput(raw, "query", [...KEY, "direction"], ["maxDepth"]), readViewer(rawViewer)];
      const items = await load(viewer);
      const root = find(items, query, "query").summary;
      const known = new Map(items.map(({ summary }) => [refOf(summary), summary]));
      const [imports, dependents] = [new Map<string, DependencyEdge[]>(), new Map<string, DependencyEdge[]>()];
      for (const { summary } of items) for (const pin of summary.composedLineagePins) {
        const edge: DependencyEdge = Object.freeze({ from: keyOf(summary), to: pin && keyOf(pin), importAlias: pin?.importAlias ?? null, templateDigestSha256: pin?.templateDigestSha256 ?? null });
        for (const [index, end] of [[imports, edge.from], [dependents, edge.to]] as const) {
          const held = index.get(refOf(end));
          if (held === undefined) index.set(refOf(end), [edge]);
          else held.push(edge);
        }
      }
      const nodes = new Map<string, DependencyNode>([[refOf(root), Object.freeze({ key: keyOf(root), depth: 0, template: root })]]);
      const edges = new Set<DependencyEdge>();
      let truncated = false;
      const walk = (index: ReadonlyMap<string, readonly DependencyEdge[]>, far: "from" | "to"): void => {
        const seen = new Set([refOf(root)]);
        let frontier = [refOf(root)];
        for (let depth = 1; frontier.length > 0; depth += 1) {
          const found = frontier.flatMap((ref) => index.get(ref) ?? []);
          if (found.length > 0 && depth > (query.maxDepth ?? Infinity)) { truncated = true; return; }
          frontier = [];
          for (const edge of found) {
            const ref = refOf(edge[far]);
            if (!nodes.has(ref) && nodes.size > THIRD_PARTY_MAX_COMPOSITION_TARGETS) { truncated = true; continue; }
            if (!nodes.has(ref)) nodes.set(ref, Object.freeze({ key: edge[far], depth, template: known.get(ref) ?? null }));
            if (!seen.has(ref)) { seen.add(ref); frontier.push(ref); }
            edges.add(edge);
          }
        }
      };
      if (query.direction !== "dependents") walk(imports, "to");
      if (query.direction !== "imports") walk(dependents, "from");
      const byEnds = (a: DependencyEdge, b: DependencyEdge): number => compareKeys(a.from, b.from) || compareKeys(a.to, b.to) || order(a.importAlias ?? "", b.importAlias ?? "");
      return Object.freeze({ ok: true as const, status: "ok" as const, nodes: Object.freeze([...nodes.values()].sort((a, b) => compareKeys(a.key, b.key))), edges: Object.freeze([...edges].sort(byEnds)), truncated });
    }),
  });
}
