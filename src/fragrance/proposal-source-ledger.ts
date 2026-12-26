import { digestOfPreimage } from "../authoring/index.js";
import type { AdmissionState, GraphId, SourceDependency, SourceMetadata, SourcePatch } from "./proposal-admission-schema.js";
import type { FragranceProposalChange } from "./proposal-schema.js";

type Registration = Extract<FragranceProposalChange, { op: "proposeSourceRelease" | "amendSourceRelease" }>;
type Draft = Registration["draft"];
type SourceRef = NonNullable<Draft["previousReleaseId"]>;
type AllocationKind = "resource" | "sourceRelease";
type Allocation = { kind: AllocationKind; localKey: string; proposalId: string; id: string };
type Options = { graphId: GraphId; baseRevision: string; policyDigest: string };

const graphIds = ["G1", "G3", "GF", "GI"] as const;
type LedgerRevisions = Record<GraphId, string>;

export function sourceLedgerRevisions(ledger: AdmissionState["sourceLedger"]): LedgerRevisions {
  return {
    G1: revisionFor("G1"), G3: revisionFor("G3"), GF: revisionFor("GF"), GI: revisionFor("GI"),
  };
  function revisionFor(graphId: GraphId): string {
    return digestOfPreimage({ graphId, rows: ledger.filter((row) => row.graphId === graphId) });
  }
}

export function planSourceLedger(
  options: Options,
  ledger: AdmissionState["sourceLedger"],
  ledgerRevisions: LedgerRevisions,
) {
  const { graphId, baseRevision, policyDigest } = options;
  const published = new Map(graphIds.map((graph) => [graph, new Map(ledger
    .filter((row) => row.graphId === graph).map((row) => [row.sourceReleaseId, row]))]));
  const publishedResources = new Set([...published.get(graphId)!.values()].map((row) => row.resourceId));
  const allocations: Allocation[] = [];
  const localResources = new Map<string, string>();
  const localReleases = new Map<string, SourcePatch>();
  const edited = new Set<string>();
  const dependencies = new Map<string, SourceDependency>();

  function allocate(kind: AllocationKind, localKey: string, proposalId: string): string {
    const id = digestOfPreimage({ domain: "engram.fragrance-source-id/0.1.0", graphId, baseRevision, kind, proposalId, localKey });
    allocations.push({ kind, localKey, proposalId, id });
    return id;
  }
  function resolveResource(ref: Draft["resourceId"], proposalId: string): string {
    if (ref.kind === "existing") {
      if (!publishedResources.has(ref.id)) throw new Error("resourceId does not resolve in the pinned graph");
      return ref.id;
    }
    const earlier = localResources.get(ref.localKey);
    if (earlier !== undefined) return earlier;
    const allocated = allocate("resource", ref.localKey, proposalId);
    localResources.set(ref.localKey, allocated);
    return allocated;
  }
  function resolveSource(ref: SourceRef, currentId: string): { row: SourcePatch; pin: SourceDependency } {
    const qualified = typeof ref === "object" && ref.kind === "sourceRelease" ? ref : undefined;
    if (qualified && qualified.releasePin !== ledgerRevisions[qualified.graphId]) {
      throw new Error("source dependency releasePin does not match the current graph ledger pin");
    }
    const row = typeof ref === "string" ? published.get(graphId)!.get(ref)
      : ref.kind === "new" ? localReleases.get(ref.localKey)
      : published.get(qualified?.graphId ?? graphId)!.get(ref.id);
    if (!row) throw new Error("source reference must resolve in the pinned graph ledger or to an earlier local source release");
    if (row.graphId === graphId && row.sourceReleaseId === currentId) throw new Error("a source release cannot depend on itself");
    const pin = {
      graphId: row.graphId, sourceReleaseId: row.sourceReleaseId, metadataDigest: row.metadataDigest,
      ...(qualified && { releasePin: qualified.releasePin }),
    };
    dependencies.set(digestOfPreimage(pin), pin);
    return { row, pin };
  }

  function plan(change: Registration, proposalId: string): SourcePatch {
    const { resourceId: resourceRef, sourceReleaseId: releaseRef, previousReleaseId, upstreamSources, ...draft } = change.draft;
    const resourceId = resolveResource(resourceRef, proposalId);
    if (releaseRef.kind === "new" && localReleases.has(releaseRef.localKey)) throw new Error("duplicate local source release key");
    const sourceReleaseId = releaseRef.kind === "new" ? allocate("sourceRelease", releaseRef.localKey, proposalId) : releaseRef.id;
    const current = published.get(graphId)!.get(sourceReleaseId);
    const prior = previousReleaseId === undefined ? undefined : resolveSource(previousReleaseId, sourceReleaseId);
    if (prior && (prior.row.resourceId !== resourceId || prior.row.graphId !== graphId)) {
      throw new Error("previousReleaseId must identify an earlier release of this resource in this graph");
    }
    if (change.op === "amendSourceRelease") {
      if (!current || current.resourceId !== resourceId || current.metadataDigest !== change.previousMetadataDigest) {
        throw new Error("previousMetadataDigest does not match the pinned source release metadata");
      }
      if (current.draft.edition !== draft.edition || (current.draft.digest.state === "resolved" &&
        digestOfPreimage(current.draft.digest) !== digestOfPreimage(draft.digest))) {
        throw new Error("a different edition or source digest requires a new source release");
      }
      if (prior && prior.pin.sourceReleaseId !== current.previousRelease?.sourceReleaseId) {
        throw new Error("previousReleaseId is immutable on an existing release");
      }
      const pin = { graphId, sourceReleaseId, metadataDigest: current.metadataDigest };
      dependencies.set(digestOfPreimage(pin), pin);
    } else if (current) {
      throw new Error("allocated source release already exists");
    }
    if (edited.has(sourceReleaseId)) throw new Error("a batch can change a source release only once");
    edited.add(sourceReleaseId);

    const previousRelease = current?.previousRelease ?? prior?.pin;
    const metadata: SourceMetadata = {
      graphId, resourceId, sourceReleaseId, draft,
      metadataRevision: (current?.metadataRevision ?? 0) + 1,
      ...(previousRelease && { previousRelease }),
      upstream: upstreamSources.state === "resolved"
        ? upstreamSources.refs.map((ref) => resolveSource(ref, sourceReleaseId).pin) : null,
      ...(change.op === "amendSourceRelease" && { amendmentReason: change.reason }),
    };
    const patch: SourcePatch = {
      ...metadata, metadataDigest: digestOfPreimage(metadata), policyDigest,
      clearanceStatus: "unverified", permittedUses: [], clearedCoverage: [],
    };
    if (releaseRef.kind === "new") localReleases.set(releaseRef.localKey, patch);
    return patch;
  }

  return { plan, allocations, dependencies };
}
