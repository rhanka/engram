// L08b (NOTE-D-L08 s2): the sole mesh-host importer of the eval judge ports.
// One resolution rule: a lazy dynamic import of ../scrap/mesh-host.js (never a
// file URL), whose createScrapMeshClient/preflightMeshAlias assemble the
// routed seat. tsup (splitting: false for the cli entry) inlines the module
// in dist/cli.js, so the same Node resolution of the optional peer
// @sentropic/llm-mesh applies in the source tree, in dist and installed.
import type {
  ScrapMeshClient, ScrapMeshDeps, ScrapMeshResolved,
} from "../scrap/mesh-host.js";

export type JudgeMeshDeps = ScrapMeshDeps;
export interface JudgeMeshRuntime {
  readonly createScrapMeshClient: (alias: string, deps?: ScrapMeshDeps) => Promise<ScrapMeshClient>;
  readonly preflightMeshAlias: (
    alias: string,
    deps?: Pick<ScrapMeshDeps, "probeClaudeCli" | "normalizeModelId" | "loadMeshRuntime">,
  ) => Promise<ScrapMeshResolved & { readonly claudeCaps?: unknown }>;
}
export type LoadJudgeMeshRuntime = () => Promise<JudgeMeshRuntime>;

const PEER_PHRASE = "requires the optional peer package \"@sentropic/llm-mesh\"";
const PEER_TARGET_RE = new RegExp(
  "(?:Cannot find (?:package|module)|Failed to (?:resolve import|load url))\\s+(['\"]?)@sentropic\\/llm-mesh"
    + "(?:\\/[^\\s'\"(),;]+)?\\1(?=$|[\\s.,;:)])",
  "i",
);

/** True when a failure is the absent optional peer @sentropic/llm-mesh (NOTE-D-L08 s2). */
export function isMeshPeerMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes(PEER_PHRASE)) {
    return true;
  }
  if (PEER_TARGET_RE.test(message)) {
    return true;
  }
  const code = (error as { code?: unknown } | null)?.code;
  return (code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND") && message.includes("@sentropic/llm-mesh");
}

/** Lazily load the scrap mesh host; the only runtime resolution is Node's. */
export async function loadJudgeMeshRuntime(): Promise<JudgeMeshRuntime> {
  const mod = await import("../scrap/mesh-host.js");
  return {
    createScrapMeshClient: mod.createScrapMeshClient,
    preflightMeshAlias: mod.preflightMeshAlias,
  };
}
