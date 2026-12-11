// EM-J3b fixr1 split (B1): the synchronous child-process text transport for
// the production judge port. The llm-mesh bridge client is async-only, while
// ExecutionPort.call is synchronous, so one bridge generation runs in a
// short-lived child Node process and its verdict text returns on stdout.
// The bridge entry is resolved lazily by file URL (source tree, built dist,
// or bundled chunk sibling); the child imports the public bridge surface
// (createGraphifyMesh + meshTextJsonClient from src/llm-mesh-bridge.ts via
// the llm-mesh entry) plus the facade/node seat runtime, mirroring the
// routed-mesh assembly in src/scrap/mesh-host.ts. No credential is passed
// to, or logged by, this process: seat auth is acquired by the mesh
// transport from the host keyring inside the child. The request travels on
// stdin, never argv; failures carry only a closed transport sub-cause.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { JudgeSeat } from "./judge-types.js";

export interface JudgeBridgeTextRequest {
  readonly seat: JudgeSeat;
  readonly provider: string;
  readonly model: string;
  readonly bridgeUrl: string;
  readonly ownerScopeRef: string;
  readonly principalRef: string;
  readonly schema: string;
  readonly prompt: string;
}
export type JudgeBridgeTextTransport = (request: JudgeBridgeTextRequest) => string;

const BRIDGE_URL_CANDIDATES: readonly string[] = [
  "../llm-mesh-bridge.js",
  "../../dist/llm-mesh.js",
  "./llm-mesh.js",
  "../llm-mesh.js",
];
const CHILD_TIMEOUT_MS = 600_000;
const CHILD_MAX_BUFFER = 1_048_576;

const CHILD_LINES: readonly string[] = [
  'const fs = await import("node:fs");',
  'const os = await import("node:os");',
  'const path = await import("node:path");',
  'const request = JSON.parse(fs.readFileSync(0, "utf8"));',
  'const bridge = await import(request.bridgeUrl);',
  'const facadeMod = await import("@sentropic/llm-mesh/facade");',
  'const nodeMod = await import("@sentropic/llm-mesh/node");',
  'const meshPkg = await import("@sentropic/llm-mesh");',
  'const profile = meshPkg.modelProfiles.find((entry) => entry.modelId === request.model);',
  'if (!profile) {',
  '  throw new Error("unknown judge model");',
  '}',
  'if (request.provider !== "mesh" && profile.providerId !== request.provider) {',
  '  throw new Error("cross-family judge model");',
  '}',
  'const keyring = new nodeMod.EncryptedFileKeyring();',
  'const facade = facadeMod.createLlmMeshFacade({ mode: "cli", keyring, configResolver: { resolveConfig: async () => ({}) } });',
  'const routingSubject = { principalRef: request.principalRef, ownerScopeRef: request.ownerScopeRef };',
  'const plannerOf = (runtime) => facade.createRoutePlanner(runtime);',
  'const mesh = bridge.createGraphifyMesh({ routingSubject, createRoutePlanner: plannerOf });',
  'const client = bridge.meshTextJsonClient(mesh, { provider: profile.providerId, model: request.model });',
  'const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engram-judge-mesh-"));',
  'const outputPath = path.join(dir, "verdict.json");',
  'try {',
  '  await client.generateJson({ schema: request.schema, prompt: request.prompt, outputPath, maxOutputTokens: 1024 });',
  '  process.stdout.write(fs.readFileSync(outputPath, "utf8"));',
  '} finally {',
  '  fs.rmSync(dir, { recursive: true, force: true });',
  '}',
];
const CHILD_SCRIPT = CHILD_LINES.join("\n");

/** Lazy bridge-entry resolution: first existing candidate wins, else null (not configured). */
export function resolveDefaultBridgeUrl(): string | null {
  for (const candidate of BRIDGE_URL_CANDIDATES) {
    const url = new URL(candidate, import.meta.url);
    if (existsSync(fileURLToPath(url))) {
      return url.href;
    }
  }
  return null;
}

function bridgeFailure(subCause: "timeout" | "transport_error"): never {
  const error = new Error("judge bridge child process failed") as Error & { judgeSubCause: string };
  error.judgeSubCause = subCause;
  throw error;
}

/** Run one bridge generation in a child process; verdict text returns synchronously on stdout. */
export function spawnBridgeText(request: JudgeBridgeTextRequest): string {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", CHILD_SCRIPT], {
    input: JSON.stringify(request),
    encoding: "utf8",
    cwd: dirname(fileURLToPath(request.bridgeUrl)),
    timeout: CHILD_TIMEOUT_MS,
    maxBuffer: CHILD_MAX_BUFFER,
  });
  if (result.error) {
    const code = (result.error as { code?: unknown }).code;
    bridgeFailure(code === "ETIMEDOUT" ? "timeout" : "transport_error");
  }
  if (result.status !== 0) {
    bridgeFailure("transport_error");
  }
  return result.stdout;
}
