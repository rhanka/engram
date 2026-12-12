// L08b fixr1 (NOTE-D-L08 s2/s3; REVIEW-L08b B3/M1/M3): the production llm-mesh
// judge port over a fake judge mesh runtime only. No network, no credential, no
// child process. Every refusal is coded, the maker check is mandatory (an
// unmapped seat never reaches the peer), availability equals dispatch
// prerequisites, and `call` only ever returns a closed outcome.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  JUDGE_CITE_PROMPT_CONTRACT, JUDGE_CITE_SYSTEM_PROMPT, JUDGE_VERDICT_SCHEMA,
  judgeCiteEffectiveRequest, judgeCitePromptDigest,
} from "../src/eval/judge-cite-prompt.js";
import { createJudgeMeshPort, preflightJudgeMeshSeats } from "../src/eval/judge-mesh-port.js";
import type { SeatRequest } from "../src/eval/judge-run.js";
import type { JudgeSeat } from "../src/eval/judge-types.js";
import {
  DIG, NO_SCOPE, PEER_MISSING, SRC, depsOf, fakeRuntime, identityOf, preflightOf, requestOf, seatOf,
} from "./eval-judge-mesh-port-fake.js";

/** Independent renderer over the digested contract: the transport assembly's own preimage. */
const contractRenderOf = (request: SeatRequest): string => JUDGE_CITE_PROMPT_CONTRACT
  .replace("{{value}}", String(request.payload.value))
  .replace("{{fieldPath}}", String(request.payload.fieldPath))
  .replace("{{quote}}", String(request.payload.quote))
  .replace("{{sourceSha256}}", String(request.payload.sourceSha256))
  .replace("{{source excerpt}}", String(request.payload.excerpt));
const sha256Of = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

describe("eval judge mesh port preflight (L08b fixr1 B3, M3)", () => {
  it("preflight_refuses_alias_peer_family_digest_direct_or_unmapped", async () => {
    const badAlias = fakeRuntime();
    expect((await preflightOf([seatOf("fixture-seat-a", "model-unknown")], depsOf(badAlias))).startsWith("JUDGE_MESH_ALIAS_INVALID|")).toBe(true);
    expect(badAlias.createAliases).toEqual([]);
    expect(badAlias.generateInputs).toEqual([]);
    expect((await preflightOf([seatOf("fixture-seat-a", "model-a")], depsOf(fakeRuntime(), { loadJudgeMeshRuntime: async () => { throw new Error(PEER_MISSING); } }))).startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    const peerPreflight = fakeRuntime({ preflightError: new Error(PEER_MISSING) });
    expect((await preflightOf([seatOf("fixture-seat-a", "model-a")], depsOf(peerPreflight))).startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expect(peerPreflight.createAliases).toEqual([]);
    const peerCreate = fakeRuntime({ createError: new Error(PEER_MISSING) });
    expect((await preflightOf([seatOf("fixture-seat-a", "model-a")], depsOf(peerCreate))).startsWith("JUDGE_PORT_UNCONFIGURED|")).toBe(true);
    expect((await preflightOf([seatOf("fixture-seat-a", "model-b")], depsOf(fakeRuntime()))).startsWith("JUDGE_SEAT_FAMILY_MISMATCH|")).toBe(true);
    expect((await preflightOf([seatOf("fixture-seat-a", "model-a", DIG("9"))], depsOf(fakeRuntime()))).startsWith("JUDGE_PROMPT_DIGEST_MISMATCH|")).toBe(true);
    const direct: JudgeSeat = { provider: "anthropic", seatId: "fixture-seat-a", identity: identityOf("model-a") };
    expect((await preflightOf([direct], depsOf(fakeRuntime()))).startsWith("JUDGE_SEAT_TRANSPORT_UNSUPPORTED|")).toBe(true);
  });

  it("unmapped_seat_refuses_at_preflight_before_the_peer_loads", async () => {
    const production = fakeRuntime();
    const productionSeen = await preflightOf([seatOf("fixture-seat-a", "model-a")], {
      loadJudgeMeshRuntime: production.loader,
      meshDeps: { ownerScopes: ["owner:test"] },
      env: {},
    });
    expect(productionSeen.startsWith("JUDGE_SEAT_MAKER_UNMAPPED|")).toBe(true);
    // The counted loader is instrumented itself: an unmapped seat never loads the mesh runtime.
    expect(production.loads()).toBe(0);
    expect(production.preflightAliases).toEqual([]);
    expect(production.createAliases).toEqual([]);
    const directPeer = fakeRuntime();
    const directSeen = await preflightOf([seatOf("fixture-seat-a", "model-a")], depsOf(directPeer, { makerOfSeat: undefined }));
    expect(directSeen.startsWith("JUDGE_SEAT_MAKER_UNMAPPED|")).toBe(true);
    expect(directPeer.loads()).toBe(0);
    // coral-seat-1 is not in the production registry either; atlas-seat-1 is mapped to family "atlas".
    expect((await preflightOf([seatOf("coral-seat-1", "model-c")], depsOf(fakeRuntime(), { makerOfSeat: undefined }))).startsWith("JUDGE_SEAT_MAKER_UNMAPPED|")).toBe(true);
    expect((await preflightOf([seatOf("atlas-seat-1", "model-a")], depsOf(fakeRuntime(), { makerOfSeat: undefined }))).startsWith("JUDGE_SEAT_FAMILY_MISMATCH|")).toBe(true);
    // A mapped seat does reach the loader exactly once and preflights exactly one alias.
    const mapped = fakeRuntime();
    expect((await preflightOf([seatOf("fixture-seat-a", "model-a")], depsOf(mapped))).startsWith("no-throw|")).toBe(true);
    expect(mapped.loads()).toBe(1);
    expect(mapped.preflightAliases).toEqual(["model-a"]);
  });
});

describe("eval judge mesh port dispatch (L08b fixr1 M1/M3)", () => {
  it("availability_equals_dispatch_prerequisites", async () => {
    const fake = fakeRuntime();
    const port = createJudgeMeshPort(depsOf(fake));
    const good = seatOf("fixture-seat-a", "model-a");
    expect(await port.availability(requestOf(good))).toBe("available");
    expect(await port.availability(requestOf(seatOf("fixture-seat-a", "model-unknown")))).toBe("unavailable");
    expect(await port.availability(requestOf(seatOf("fixture-seat-a", "model-b")))).toBe("unavailable");
    expect(await port.availability(requestOf(seatOf("fixture-seat-a", "model-a", DIG("9"))))).toBe("unavailable");
    expect(await port.availability(requestOf({ provider: "mesh", seatId: "unmapped-seat", identity: identityOf("model-a") }))).toBe("unavailable");
    const scopeLess = createJudgeMeshPort(depsOf(fakeRuntime({ createError: new Error(NO_SCOPE) })));
    expect(await scopeLess.availability(requestOf(good))).toBe("unavailable");
    const outcome = await port.call(requestOf(good));
    expect(outcome).toEqual({ kind: "verdict", acceptable: true, reasonCode: "paraphrase-support" });
    expect(fake.createAliases).toEqual(["model-a"]);
  });

  it("call_returns_only_closed_outcomes", async () => {
    const seat = seatOf("fixture-seat-a", "model-a");
    expect(await createJudgeMeshPort(depsOf(fakeRuntime({ behavior: { kind: "text", text: '{"abstained":true}' } }))).call(requestOf(seat))).toEqual({ kind: "abstained" });
    expect(await createJudgeMeshPort(depsOf(fakeRuntime({ behavior: { kind: "text", text: "not json" } }))).call(requestOf(seat))).toEqual({ kind: "failed", subCause: "malformed_output" });
    expect(await createJudgeMeshPort(depsOf(fakeRuntime({ behavior: { kind: "throw" } }))).call(requestOf(seat))).toEqual({ kind: "failed", subCause: "transport_error" });
    expect(await createJudgeMeshPort(depsOf(fakeRuntime({ behavior: { kind: "hang" } }), { timeoutMs: 20 })).call(requestOf(seat))).toEqual({ kind: "failed", subCause: "timeout" });
    const failed = { kind: "failed", subCause: "transport_error" };
    expect(await createJudgeMeshPort(depsOf(fakeRuntime({ preflightError: new Error(PEER_MISSING) }))).call(requestOf(seat))).toEqual(failed);
    expect(await createJudgeMeshPort(depsOf(fakeRuntime({ createError: new Error(NO_SCOPE) }))).call(requestOf(seat))).toEqual(failed);
    expect(await createJudgeMeshPort(depsOf(fakeRuntime())).call(requestOf(seatOf("unmapped-seat", "model-a")))).toEqual(failed);
    expect(await createJudgeMeshPort(depsOf(fakeRuntime())).call(requestOf({ provider: "anthropic", seatId: "fixture-seat-a", identity: identityOf("model-a") }))).toEqual(failed);
  });

  it("alias_is_identity_model_verbatim_and_the_effective_request_is_the_digested_contract", async () => {
    const alias = "anthropic:claude-opus-5-5-high";
    const fake = fakeRuntime({ providers: { [alias]: "anthropic" } });
    const port = createJudgeMeshPort(depsOf(fake));
    const seat = seatOf("fixture-seat-claude", alias);
    await preflightJudgeMeshSeats([seat], port);
    expect((await port.call(requestOf(seat))).kind).toBe("verdict");
    expect(fake.preflightAliases).toEqual([alias]);
    expect(fake.createAliases).toEqual([alias]);
    expect(fake.generateInputs).toHaveLength(1);
    const input = fake.generateInputs[0]!;
    expect(Object.keys(input).sort()).toEqual(["maxOutputTokens", "prompt", "schema", "systemPrompt", "validateResponse"]);
    // fixr3 B2: the judge instructions travel in the transport's actual system slot, never in the user message.
    expect(input.systemPrompt).toBe(JUDGE_CITE_SYSTEM_PROMPT);
    expect(input.schema).toBe(JUDGE_VERDICT_SCHEMA);
    const prompt = String(input.prompt);
    expect(prompt).toContain("Le 100 Rue B se trouve a Brighton.");
    expect(prompt).toContain(`sourceSha256: ${SRC}`);
    expect(prompt).not.toContain(JUDGE_CITE_SYSTEM_PROMPT);
    // The bytes actually handed to the transport are the digested contract, rendered for this unit.
    const effective = judgeCiteEffectiveRequest(String(input.systemPrompt), prompt);
    expect(effective).toBe(contractRenderOf(requestOf(seat)));
    expect(sha256Of(JUDGE_CITE_PROMPT_CONTRACT)).toBe(judgeCitePromptDigest());
    expect(judgeCitePromptDigest()).toBe(seat.identity.promptDigest);
    expect(JSON.stringify(input)).not.toContain("credential");
    expect(JSON.stringify(input)).not.toContain("owner:test");
  });
});
