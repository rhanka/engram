// Shared fixture for the L08b judge mesh tests (fixr1 M2/M4): the deps the real
// `src/scrap/mesh-host.ts` assembly is handed, plus the fixture maker registry,
// the trio and the production-shaped assembled modules from
// `eval-judge-mesh-peers.ts`. No peer install, no network, no credential.
import type { ScrapMeshDeps } from "../src/scrap/mesh-host.js";
import { judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import type { MakerOfSeat } from "../src/eval/judge-mesh-resolve.js";
import type { JudgeTrio } from "../src/eval/judge-trio.js";
import type { JudgeSeat } from "../src/eval/judge-types.js";
import { peerFixture, type MeshSeen, type PeerFixture, type PeerOptions } from "./eval-judge-mesh-peers.js";

export type { MeshSeen } from "./eval-judge-mesh-peers.js";

export interface MeshFixture extends PeerFixture {
  readonly seen: MeshSeen;
  readonly deps: (over?: Partial<ScrapMeshDeps>) => ScrapMeshDeps;
}

/** One fixture mesh: recorded calls, the deps the host assembly consumes. */
export function fixtureMesh(over: PeerOptions = {}): MeshFixture {
  const seen: MeshSeen = { prompts: [], systems: [], providers: [], planInputs: [], subjects: [], claudeRequests: [] };
  const peer = peerFixture(seen, over);
  return {
    ...peer,
    seen,
    deps: (depsOver: Partial<ScrapMeshDeps> = {}) => ({
      loadMeshRuntime: async () => peer.modules,
      facade: peer.facade as never,
      adapterClients: peer.adapterClients,
      ownerScopes: ["owner:test"],
      principalRef: "engram-judge-cli",
      ...depsOver,
    }),
  };
}

/** Fixture maker registry: the seats these tests pin, mapped onto fixture provider families. */
export const fixtureMakerOf: MakerOfSeat = (seat: JudgeSeat) => {
  const families: Record<string, { maker: string; family: string }> = {
    "mesh/fixture-seat-a": { maker: "fixture-a", family: "gemini" },
    "mesh/fixture-seat-b": { maker: "fixture-b", family: "openai" },
    "mesh/fixture-seat-c": { maker: "fixture-c", family: "muse" },
    "mesh/fixture-seat-claude": { maker: "fixture-d", family: "anthropic" },
  };
  return families[`${seat.provider}/${seat.seatId}`] ?? null;
};

/** The fixture trio: three mesh seats carrying the exact J-CITE prompt digest. */
export function fixtureTrio(over: { readonly tieBreakerModel?: string } = {}): JudgeTrio {
  const seat = (seatId: string, model: string, modelVersion: string | null): JudgeSeat => ({
    provider: "mesh", seatId, identity: { model, modelVersion, promptDigest: judgeCitePromptDigest() },
  });
  return {
    primaryA: seat("fixture-seat-a", "model-a", null),
    primaryB: seat("fixture-seat-b", "model-b", "v1"),
    tieBreaker: seat("fixture-seat-c", over.tieBreakerModel ?? "model-c", "v2"),
  };
}
