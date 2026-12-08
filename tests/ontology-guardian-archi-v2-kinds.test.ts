// archi@2 kinds: commons + application cards (r4 §3.2-3.3, D2-D4).
import { describe, expect, it } from "vitest";
import { ARCHI2_COMPONENT_SCOPE_KINDS, ARCHI2_KINDS, ARCHI2_LIFECYCLE } from "../src/ontology-guardian/archi2-kinds.js";
type A = Record<string, any>;
const attrs = (id: string) => (ARCHI2_KINDS.find((k) => (k as unknown as A)["id"] === id)! as unknown as A)["attributes"] as A[];
const get = (id: string, name: string) => attrs(id).find((a) => a["name"] === name);
const forms = (id: string) => (get(id, "form")!["values"] as string[]);
describe("archi@2 kinds (K1)", () => {
  it("declares 6 kinds with exact forms", () => {
    expect(ARCHI2_KINDS.map((k) => (k as unknown as A)["id"]).slice(0, 6)).toEqual(["component", "runtime", "service", "api", "store", "artifact"]);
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
// K2a: container kinds (system|repo|package, r4 §3.3).
describe("archi@2 kinds (K2a)", () => {
  it("appends the 3 container kinds in source order", () => {
    expect(ARCHI2_KINDS.map((k) => (k as unknown as A)["id"])).toEqual([
      "component", "runtime", "service", "api", "store", "artifact", "system", "repo", "package"]);
  });
  it("flags exactly the 3 container kinds", () => {
    expect(ARCHI2_KINDS.filter((k) => (k as unknown as A)["container"] === true).map((k) => (k as unknown as A)["id"])).toEqual(["system", "repo", "package"]);
    expect(ARCHI2_KINDS.filter((k) => (k as unknown as A)["container"] === true)).toHaveLength(3);
  });
  it("keeps repoKey on repo only (D3 self-management arm)", () => {
    expect(get("repo", "repoKey")).toMatchObject({ pattern: "^[a-z0-9._-]+(/[a-z0-9._-]+)?$", maxLength: 80 });
    for (const k of ARCHI2_KINDS) {
      const names = attrs((k as unknown as A)["id"]).map((a) => a["name"]);
      if ((k as unknown as A)["id"] === "repo") expect(names).toContain("repoKey"); else expect(names).not.toContain("repoKey");
    }
  });
  it("takes the D3/D4 scope on the 8 managed kinds, schema-optional", () => {
    expect(ARCHI2_COMPONENT_SCOPE_KINDS).toEqual(["component", "runtime", "service", "api", "store", "system", "repo", "package"]);
    for (const id of ["system", "repo", "package"]) for (const n of ["ownershipScope", "managingRepo", "vendorRef", "granularity", "qualifiedPath"]) expect(get(id, n), `${id}.${n}`).toBeDefined();
    for (const id of ["system", "repo", "package"]) for (const n of ["ownershipScope", "managingRepo", "vendorRef", "granularity", "qualifiedPath"]) expect(get(id, n)!.required, `${id}.${n}`).toBeUndefined();
  });
  it("declares the r4 §3.3 container forms and kind-specific attributes", () => {
    expect(forms("system")).toEqual(["domain", "system", "subsystem"]);
    expect(forms("repo")).toEqual(["git", "monorepo"]);
    expect(forms("package")).toEqual(["library", "plugin", "app", "container-image", "vm-image", "chart"]);
    expect(get("package", "version")).toMatchObject({ required: true });
    expect(get("system", "registryType")?.values).toEqual(["npm", "github", "oci"]);
    expect(get("repo", "url")?.required).toBeUndefined();
  });
  it("declares referenceModel on system only among the containers (r4 §3.2)", () => {
    expect(get("system", "referenceModel")).toBeDefined();
    for (const id of ["repo", "package"]) expect(attrs(id).map((a) => a["name"])).not.toContain("referenceModel");
  });
  it("shares no attribute object across rows (mutating readers)", () => {
    const all = ARCHI2_KINDS.flatMap((k) => (k as unknown as A)["attributes"] as A[]);
    expect(new Set(all).size).toBe(all.length);
    for (const a of (ARCHI2_KINDS[0] as unknown as A)["attributes"] as A[]) a["mutated"] = true;
    const seen: string[] = [];
    for (const k of ARCHI2_KINDS.slice(1)) for (const a of (k as unknown as A)["attributes"] as A[]) if (a["mutated"] === true) seen.push(`${(k as unknown as A)["id"]}.${a["name"]}`);
    expect(seen).toEqual([]);
  });
  it("closes the attribute name set of every kind (§3.2 commons + §3.3 row)", () => {
    const COMMON = ["name", "shortName", "role", "lifecycle", "externalVendor", "plateauIds", "otel", "evidence", "category"];
    const SCOPE = "ownershipScope managingRepo vendorRef granularity qualifiedPath";
    const OWN = `component form ${SCOPE} referenceModel|runtime form ${SCOPE} packaging serviceModel environment replicas|service form ${SCOPE} serviceModel environment referenceModel|api form ${SCOPE} access authScheme specRef|store form ${SCOPE} writerPolicy dataClass serviceModel environment|artifact form|system form ${SCOPE} referenceModel registryType|repo form ${SCOPE} repoKey url|package form ${SCOPE} version purl`;
    for (const spine of OWN.split("|")) {
      const [id, ...own] = spine.split(" ") as [string, ...string[]];
      expect(attrs(id).map((a) => a["name"]).sort(), id).toEqual([...COMMON, ...own].sort());
    }
  });
});
