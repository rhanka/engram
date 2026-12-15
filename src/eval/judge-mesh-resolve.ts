// L08b fixr1 (NOTE-D-L08 s2/s3; REVIEW-L08b B3/M1/M2): the one per-seat
// resolution rule behind the production judge port, split from the port
// surface under the per-file ceiling. A seat resolves only when it is mapped in
// the maker map (mandatory, not best effort), routes through the mesh, the peer
// loads, its alias preflights, the resolved provider equals the mapped family
// and identity.promptDigest matches the effective J-CITE prompt bytes. The
// owner-scope reference is explicit mesh deps first, else the injected env,
// else the host env: a routing identity only, engram reads no credential.
import { failCli } from "./judge-cite-cli-port.js";
import { judgeCitePromptDigest } from "./judge-cite-prompt.js";
import type { JudgeMeshDeps, JudgeMeshRuntime, LoadJudgeMeshRuntime } from "./judge-mesh-runtime.js";
import { isMeshPeerMissing } from "./judge-mesh-runtime.js";
import { makerOfSeat, type MakerEntry } from "./maker-map.js";
import type { JudgeSeat } from "./judge-types.js";

/** Routing env name for the owner-scope reference (never a credential, SPEC s10). */
export const JUDGE_MESH_OWNER_SCOPE_ENV = "ENGRAM_MESH_OWNER_SCOPE";

/** One resolved routed seat: the client the port generates through. */
export type ResolvedSeat = Awaited<ReturnType<JudgeMeshRuntime["createScrapMeshClient"]>>;
/** The maker lookup: the production closed map by default, a fixture registry in tests. */
export type MakerOfSeat = (seat: JudgeSeat) => MakerEntry | null;
export interface SeatResolutionContext {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly meshDeps?: JudgeMeshDeps;
  readonly loadRuntime: LoadJudgeMeshRuntime;
  readonly makerOf: MakerOfSeat;
}
const causeOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The owner-scope reference: explicit mesh deps, else the injected env, else the host env. */
export function ownerScopeDeps(deps: Pick<SeatResolutionContext, "env" | "meshDeps">): JudgeMeshDeps | undefined {
  if (deps.meshDeps?.ownerScopes !== undefined) {
    return deps.meshDeps;
  }
  const raw = (deps.env ?? process.env)[JUDGE_MESH_OWNER_SCOPE_ENV];
  const scope = typeof raw === "string" ? raw.trim() : "";
  if (scope.length === 0) {
    return deps.meshDeps;
  }
  return { ...deps.meshDeps, ownerScopes: [scope] };
}

function failCreate(error: unknown): never {
  if (isMeshPeerMissing(error)) {
    failCli("JUDGE_PORT_UNCONFIGURED", `llm-mesh peer is not installed (${causeOf(error)})`);
  }
  const message = causeOf(error);
  if (/no owner scopes|no usable mesh seat/.test(message)) {
    failCli("JUDGE_PORT_UNCONFIGURED", `no usable mesh seat (set ${JUDGE_MESH_OWNER_SCOPE_ENV} or enroll a seat; ${message})`);
  }
  if (/provider family|cross-family|resolves to another/.test(message)) {
    failCli("JUDGE_SEAT_FAMILY_MISMATCH", message);
  }
  return failCli("JUDGE_MESH_ALIAS_INVALID", message);
}

function failAlias(seat: JudgeSeat, error: unknown): never {
  if (isMeshPeerMissing(error)) {
    failCli("JUDGE_PORT_UNCONFIGURED", `llm-mesh peer is not installed (${causeOf(error)})`);
  }
  return failCli("JUDGE_MESH_ALIAS_INVALID", `seat ${seat.provider}/${seat.seatId}: ${causeOf(error)}`);
}

/** Resolve one seat through the single resolution rule; every failure is a coded refusal. */
export async function resolveJudgeSeat(seat: JudgeSeat, ctx: SeatResolutionContext, promptDigest = judgeCitePromptDigest()): Promise<ResolvedSeat> {
  if (seat.provider !== "mesh") {
    failCli("JUDGE_SEAT_TRANSPORT_UNSUPPORTED", `direct seat provider "${seat.provider}" is refused; judge seats route through the llm-mesh gateway`);
  }
  const mapped = ctx.makerOf(seat);
  if (mapped === null) {
    failCli(
      "JUDGE_SEAT_MAKER_UNMAPPED",
      `seat ${seat.provider}/${seat.seatId} is not in the maker map; every production judge seat must be mapped`,
    );
  }
  const alias = seat.identity.model;
  let runtime: JudgeMeshRuntime;
  try {
    runtime = await ctx.loadRuntime();
  } catch (error) {
    failCli("JUDGE_PORT_UNCONFIGURED", `llm-mesh judge runtime is not configured (${causeOf(error)})`);
  }
  if (promptDigest !== seat.identity.promptDigest) {
    const prompt = promptDigest === judgeCitePromptDigest() ? "J-CITE" : "judge";
    failCli("JUDGE_PROMPT_DIGEST_MISMATCH", `seat ${seat.provider}/${seat.seatId} promptDigest does not match the effective ${prompt} prompt bytes`);
  }
  let provider: string;
  try {
    const preflighted = await runtime.preflightMeshAlias(alias, ctx.meshDeps);
    provider = String(preflighted.provider);
  } catch (error) {
    return failAlias(seat, error);
  }
  if (provider !== mapped.family) {
    failCli(
      "JUDGE_SEAT_FAMILY_MISMATCH",
      `seat ${seat.provider}/${seat.seatId} resolves to provider "${provider}", maker-map family is "${mapped.family}"`,
    );
  }
  try {
    return await runtime.createScrapMeshClient(alias, ownerScopeDeps(ctx));
  } catch (error) {
    return failCreate(error);
  }
}
