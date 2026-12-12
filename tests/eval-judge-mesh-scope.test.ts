// L08b fixr1 (REVIEW-L08b M2): the owner-scope reference and the credential
// custody of the production judge port. The port forwards an owner-scope
// reference only — explicit mesh deps first, else the injected env, else the
// host env — and reads no provider credential entry at all: a proxy over
// process.env records every entry a full availability+call run touches.
import { describe, expect, it } from "vitest";
import { judgeCitePromptDigest } from "../src/eval/judge-cite-prompt.js";
import { createJudgeMeshPort, JUDGE_MESH_OWNER_SCOPE_ENV } from "../src/eval/judge-mesh-port.js";
import type { JudgeMeshDeps, JudgeMeshRuntime } from "../src/eval/judge-mesh-runtime.js";
import type { SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeSeat } from "../src/eval/judge-types.js";
import type { ScrapMeshClient, ScrapMeshDeps, ScrapMeshResolved } from "../src/scrap/mesh-host.js";
import { fixtureMakerOf } from "./eval-judge-mesh-fixture.js";

const SRC = "a".repeat(64);
const PROMPT_DIGEST = judgeCitePromptDigest();
const seatOf = (seatId: string, model: string): JudgeSeat => ({ provider: "mesh", seatId, identity: { model, modelVersion: null, promptDigest: PROMPT_DIGEST } });
const REQUEST: SeatRequest = {
  seat: seatOf("fixture-seat-a", "model-a"),
  payload: {
    judgeType: "J-CITE",
    judge: seatOf("fixture-seat-a", "model-a").identity,
    value: "Brighton",
    fieldPath: "office.city",
    quote: "100 Rue B",
    sourceSha256: SRC,
    excerpt: "Le 100 Rue B se trouve a Brighton.",
  },
  credential: null,
};
const OK_TEXT = '{"acceptable":true}';

/** Recording runtime: the owner-scope reference is all it inspects. */
function scopeRuntime(createDeps: (JudgeMeshDeps | undefined)[]): JudgeMeshRuntime {
  return {
    preflightMeshAlias: async (alias: string) => ({ provider: "gemini", model: alias } as unknown as ScrapMeshResolved),
    createScrapMeshClient: async (alias: string, deps?: ScrapMeshDeps) => {
      createDeps.push(deps);
      const client = { generateJson: async () => ({ text: OK_TEXT }) };
      const ownerScope = deps?.ownerScopes?.[0] ?? "owner:discovered";
      return { client, provider: "gemini", model: alias, ownerScope } as unknown as ScrapMeshClient;
    },
  };
}
const portOf = (createDeps: (JudgeMeshDeps | undefined)[], over: { env?: Record<string, string | undefined>; meshDeps?: JudgeMeshDeps } = {}) =>
  createJudgeMeshPort({ loadJudgeMeshRuntime: async () => scopeRuntime(createDeps), makerOfSeat: fixtureMakerOf, ...over });

describe("eval judge mesh port owner scope (L08b fixr1 M2)", () => {
  it("owner_scope_precedence_is_explicit_mesh_deps_then_injected_env_then_host_env", async () => {
    const createDeps: (JudgeMeshDeps | undefined)[] = [];
    const previous = process.env[JUDGE_MESH_OWNER_SCOPE_ENV];
    process.env[JUDGE_MESH_OWNER_SCOPE_ENV] = "owner:host-env";
    try {
      await portOf(createDeps, { meshDeps: { ownerScopes: ["owner:explicit"] }, env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: " owner:injected " } }).preflight([REQUEST.seat]);
      await portOf(createDeps, { env: { [JUDGE_MESH_OWNER_SCOPE_ENV]: "owner:injected" } }).preflight([REQUEST.seat]);
      await portOf(createDeps, { env: {} }).preflight([REQUEST.seat]);
      await portOf(createDeps).preflight([REQUEST.seat]);
    } finally {
      if (previous === undefined) {
        delete process.env[JUDGE_MESH_OWNER_SCOPE_ENV];
      } else {
        process.env[JUDGE_MESH_OWNER_SCOPE_ENV] = previous;
      }
    }
    expect(createDeps.map((deps) => deps?.ownerScopes)).toEqual([
      ["owner:explicit"],
      ["owner:injected"],
      undefined,
      ["owner:host-env"],
    ]);
  });

  it("port_reads_no_provider_credential_entry_from_the_host_env", async () => {
    const createDeps: (JudgeMeshDeps | undefined)[] = [];
    const reads: string[] = [];
    const real = process.env;
    const watched = new Proxy(real, {
      get: (target, key, receiver) => {
        if (typeof key === "string") {
          reads.push(key);
        }
        return Reflect.get(target, key, receiver);
      },
    });
    Object.defineProperty(process, "env", { value: watched, configurable: true, writable: true });
    const previous = real[JUDGE_MESH_OWNER_SCOPE_ENV];
    real[JUDGE_MESH_OWNER_SCOPE_ENV] = "owner:trace";
    try {
      const port = portOf(createDeps);
      expect(await port.availability(REQUEST)).toBe("available");
      expect(await port.call(REQUEST)).toEqual({ kind: "verdict", acceptable: true });
    } finally {
      if (previous === undefined) {
        delete real[JUDGE_MESH_OWNER_SCOPE_ENV];
      } else {
        real[JUDGE_MESH_OWNER_SCOPE_ENV] = previous;
      }
      Object.defineProperty(process, "env", { value: real, configurable: true, writable: true });
    }
    // Exact credential allowlist: the only env name the port may read is the owner-scope reference.
    // Anything else — a provider key, a token, a keyring secret — would show up here by name.
    expect([...new Set(reads)]).toEqual([JUDGE_MESH_OWNER_SCOPE_ENV]);
    expect(reads.every((name) => name === JUDGE_MESH_OWNER_SCOPE_ENV)).toBe(true);
    expect(createDeps[0]?.ownerScopes).toEqual(["owner:trace"]);
  });
});
