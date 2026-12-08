// archi@2 kinds: commons + application cards (r4 §3.2-3.3, D2-D4).
import { describe, expect, it } from "vitest";
import { ARCHI2_KINDS, ARCHI2_LIFECYCLE } from "../src/ontology-guardian/archi2-kinds.js";
type A = Record<string, any>;
const attrs = (id: string) => (ARCHI2_KINDS.find((k) => (k as unknown as A)["id"] === id)! as unknown as A)["attributes"] as A[];
const get = (id: string, name: string) => attrs(id).find((a) => a["name"] === name);
const forms = (id: string) => (get(id, "form")!["values"] as string[]);
describe("archi@2 kinds (K1)", () => {
  it("declares 6 kinds with exact forms", () => {
    expect(ARCHI2_KINDS.map((k) => (k as unknown as A)["id"])).toEqual(["component", "runtime", "service", "api", "store", "artifact"]);
    expect(forms("component")).toEqual(["module", "guard", "adapter", "controller", "engine", "function"]);
    expect(forms("runtime")).toEqual(["cli", "daemon", "job", "hook", "worker"]);
    expect(forms("service")).toEqual(["backend", "mcp-server", "gateway", "registry", "broker", "llm-inference"]);
    expect(forms("api")).toEqual(["http", "grpc", "mcp", "graphql", "ws", "cli", "event-topic", "sdk"]);
    expect(forms("store")).toEqual(["database", "graph", "object-store", "queue", "cache", "file", "jsonl", "secret-store"]);
    expect(forms("artifact")).toEqual(["skill", "manifest", "schema", "config", "model-weights", "doc", "sbom"]);
    for (const k of ARCHI2_KINDS) expect((k as unknown as A)["attributes"].find((a: A) => a["name"] === "form")).toMatchObject({ required: true });
  });
  it("requires granularity only on runtime/service/api/store", () => {
    for (const id of ["runtime", "service", "api", "store"]) expect(get(id, "granularity")).toMatchObject({ required: true });
    expect(get("component", "granularity")?.["required"]).toBeUndefined();
    expect(get("artifact", "granularity")).toBeUndefined();
    expect(get("runtime", "granularity")!["values"]).toEqual(["system", "repo", "package", "lib", "module", "function"]);
  });
  it("keeps D3/D4 attrs schema-optional (single emitter)", () => {
    for (const id of ["component", "runtime", "service", "api", "store"]) for (const n of ["ownershipScope", "managingRepo", "vendorRef", "qualifiedPath"]) expect(get(id, n)?.["required"]).toBeUndefined();
    expect(attrs("artifact").map((a) => a["name"])).not.toContain("ownershipScope");
  });
  it("uses D2 lifecycle without target/proposed", () => {
    expect(ARCHI2_LIFECYCLE).toEqual(["current", "new", "changed", "transitional", "deprecated", "retired"]);
    expect(get("component", "lifecycle")!["values"]).toEqual(ARCHI2_LIFECYCLE);
  });
});
