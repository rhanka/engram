import { canonicalBytes } from "../ontology-guardian/canonical-core.js";
import { isCorpusU64 } from "../storage/corpus-head.js";
import { selectCandidates, type ManagedHandle } from "./eligibility.js";
import { digestFor } from "./identity.js";
import { latentQuery, type LatentBinding, type LatentEdge } from "./latent-query.js";
import { disclose, hop, LeaseError, resolveBytes, type ByteResolution, type HopResolution } from "./leases.js";
import type { CheckedWire } from "./wire.js";

export interface ManagedLatentEdge extends Omit<LatentEdge, "evidence" | "bytes"> {
  readonly support: HopResolution;
}

interface ManagedLatentBinding extends Omit<LatentBinding, "adjacency"> {
  readonly hasMemoryIdentity: boolean;
  readonly managed: ManagedHandle;
  readonly encoderDigest: string;
  // The host serves prefix-ordered adjacency from the accepted, pinned snapshot.
  readonly adjacency: ReadonlyMap<string, readonly ManagedLatentEdge[]>;
}

class ReadInvalidated extends Error {}

export class ManagedLatentCapabilityError extends Error {
  readonly code = "CAPABILITY_UNAVAILABLE";
}

export function managedLatentQuery(
  validate: Parameters<typeof latentQuery>[0],
  input: unknown,
  binding: ManagedLatentBinding,
  scorer: Parameters<typeof latentQuery>[3],
  nowMs: () => bigint = () => process.hrtime.bigint() / 1_000_000n,
): CheckedWire {
  const startedAt = nowMs();
  const request = validate("query", "request", input).envelope;
  if (binding.hasMemoryIdentity !== true) {
    throw new ManagedLatentCapabilityError("Managed latent query requires a memory identity");
  }

  const { managed, view } = binding;
  const { handle } = managed;
  const { pin } = handle;
  const pinnedView = {
    ...view, release: pin.release_id, frameRoot: pin.frame_root, scope: pin.scope_ref,
    purpose: pin.purpose_ref, policyDigest: pin.policy_digest, validTimeMs: pin.valid_as_of_ms,
    systemCursors: pin.system_cursors, fieldViewDigest: pin.field_view_digest,
  };
  if (canonicalBytes(view) !== canonicalBytes(pinnedView) ||
      scorer.scorerDigest !== pin.scorer_digest || scorer.encoderDigest !== binding.encoderDigest) {
    throw new Error("Managed latent query pin binding mismatch");
  }

  const { addressF32Le, relationBiases, frontier, limits, ...echo } = request.body;
  const deadline = startedAt + BigInt((limits as { deadlineMs: string }).deadlineMs);
  const expired = () => nowMs() >= deadline;
  let visits = 0n;
  function refusal(error: "revoked-lease" | "deadline"): CheckedWire {
    const body = {
      ...echo, kind: "receipt", requestDigest: request.bodyDigest,
      selected: [], visits: visits.toString(), bytes: "0", status: "error", coverage: "unknown",
      bindingLimit: null, error, revalidation: error === "deadline" ? "unchecked" : "revoked",
    };
    return validate("query", "receipt", { domain: request.domain, body, bodyDigest: digestFor(request.domain, body) });
  }

  function requireEligible(supports: readonly HopResolution[]): void {
    const result = selectCandidates(managed, supports);
    if (result.status !== "ok" || result.selected.length !== supports.length) throw new ReadInvalidated();
  }

  const visited: { logicalId: string; support: HopResolution; bytes: ByteResolution }[] = [];
  class Adjacency extends Map<string, readonly LatentEdge[]> {
    override get(node: string): readonly LatentEdge[] {
      requireEligible([]);
      const edges = binding.adjacency.get(node) ?? [];
      function* project() {
        for (const edge of edges) {
          const { logicalId, support } = edge;
          let resolution: ByteResolution;
          yield {
            ...edge,
            // W05 reads the predicate only after its prefix, visit and deadline checks.
            get predicate() {
              visits += 1n;
              requireEligible([support]);
              if (support.from_id !== node || (edge.next !== null && support.to_id !== edge.next)) {
                throw new ReadInvalidated();
              }
              resolution = resolveBytes(handle, support);
              if (!isCorpusU64(resolution.byte_length)) throw new ReadInvalidated();
              requireEligible([support]);
              visited.push({ logicalId, support: { ...support }, bytes: resolution });
              return edge.predicate;
            },
            get bytes() { return BigInt(resolution.byte_length); },
            evidence: [{ evidenceId: support.evidence_id, handle: handle.handle_id }],
          };
        }
      }
      return Object.assign([], { [Symbol.iterator]: project });
    }
  }

  try {
    const result = latentQuery(validate, request, { ...binding, adjacency: new Adjacency() }, scorer, nowMs);
    const receipt = result.envelope.body;
    if (receipt.status === "error") return result;
    const selected = new Set((receipt.selected as { logicalId: string }[]).map(({ logicalId }) => logicalId));
    for (const { logicalId, support, bytes } of visited) {
      if (!selected.has(logicalId)) continue;
      if (expired()) return refusal("deadline");
      requireEligible([support]);
      const current = hop(handle, support.from_id, support.assertion_id);
      if (current.to_id !== support.to_id || current.evidence_id !== support.evidence_id) {
        throw new ReadInvalidated();
      }
      disclose(handle, bytes);
    }
    if (expired()) return refusal("deadline");
    // Include intermediate hops that may have made a selected neighbour reachable.
    requireEligible(visited.map(({ support }) => support));
    return result;
  } catch (error) {
    if (!(error instanceof ReadInvalidated || error instanceof LeaseError)) throw error;
    return refusal("revoked-lease");
  }
}
