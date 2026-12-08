// archi@2 kinds: commons + application cards (r4 §3.2-3.3, D2-D4).
import { describe, expect, it } from "vitest";
import { ARCHI2_COMPONENT_SCOPE_KINDS, ARCHI2_KINDS, ARCHI2_LIFECYCLE } from "../src/ontology-guardian/archi2-kinds.js";
type A = Record<string, any>;
const attrs = (id: string) => (ARCHI2_KINDS.find((k) => (k as unknown as A)["id"] === id)! as unknown as A)["attributes"] as A[];
const get = (id: string, name: string) => attrs(id).find((a) => a["name"] === name);
const forms = (id: string) => (get(id, "form")!["values"] as string[]);
const ARCHI2_KEY = "^[a-z][a-z0-9-]*$";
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
    for (const id of ["component", "runtime", "service", "api", "store"]) for (const n of ["ownershipScope", "managingRepo", "vendorRef", "qualifiedPath"]) expect(get(id, n), `${id}.${n}`).toBeDefined();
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
    expect(ARCHI2_KINDS.slice(0, 6).map((k) => (k as unknown as A)["id"])).toEqual(["component", "runtime", "service", "api", "store", "artifact"]);
    expect(ARCHI2_KINDS.map((k) => (k as unknown as A)["id"]).slice(6, 14)).toEqual(["system", "repo", "package", "actor", "bpmnRef", "dataEntity", "capability", "requirement"]);
  });
  it("flags exactly the 3 container kinds", () => {
    expect(ARCHI2_KINDS.filter((k) => (k as unknown as A)["container"] === true).map((k) => (k as unknown as A)["id"]).filter((id) => ["system", "repo", "package"].includes(id))).toEqual(["system", "repo", "package"]);
    expect(ARCHI2_KINDS.slice(0, 14).filter((k) => (k as unknown as A)["container"] === true)).toHaveLength(3);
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
    for (const id of ["actor", "bpmnRef", "dataEntity", "capability", "requirement"]) for (const n of ["ownershipScope", "managingRepo", "repoKey", "vendorRef", "granularity", "qualifiedPath"]) expect(get(id, n), `${id}.${n}`).toBeUndefined();
  });
  it("declares the r4 §3.3 container forms and kind-specific attributes", () => {
    expect(forms("system")).toEqual(["domain", "system", "subsystem"]);
    expect(forms("repo")).toEqual(["git", "monorepo"]);
    expect(forms("package")).toEqual(["library", "plugin", "app", "container-image", "vm-image", "chart"]);
    expect(get("package", "version")).toMatchObject({ required: true });
    expect(get("system", "registryType")?.values).toEqual(["npm", "github", "oci"]);
    expect(get("repo", "url")!.required).toBeUndefined();
  });
  it("declares referenceModel on system and capability only (r4 §3.2)", () => {
    for (const id of ["system", "capability"]) expect(get(id, "referenceModel"), id).toBeDefined();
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
    const OWN = `component form ${SCOPE} referenceModel|runtime form ${SCOPE} packaging serviceModel environment replicas|service form ${SCOPE} serviceModel environment referenceModel|api form ${SCOPE} access authScheme specRef|store form ${SCOPE} writerPolicy dataClass serviceModel environment|artifact form|system form ${SCOPE} referenceModel registryType|repo form ${SCOPE} repoKey url|package form ${SCOPE} version purl|actor form|bpmnRef form bpmnDocumentId bpmnElementId|dataEntity form domainNamespace|capability form referenceModel|requirement form targetValue`;
    for (const spine of OWN.split("|")) {
      const [id, ...own] = spine.split(" ") as [string, ...string[]];
      expect(attrs(id).map((a) => a["name"]).sort(), id).toEqual([...COMMON, ...own].sort());
    }
  });
  it("declares the r4 §3.3 strategy/process-data forms and kind-specific attributes", () => {
    expect(forms("capability")).toEqual(["domain", "technical"]);
    expect(forms("requirement")).toEqual(["functional", "slo", "compliance", "constraint"]);
    expect(forms("actor")).toEqual(["human", "agent", "team", "org", "role"]);
    expect(forms("bpmnRef")).toEqual(["collaboration", "process", "task", "participant"]);
    expect(forms("dataEntity")).toEqual(["business-object", "domain-entity", "event-payload", "master-data"]);
    expect(get("bpmnRef", "bpmnDocumentId")).toEqual({ name: "bpmnDocumentId", kind: "text", required: true, maxLength: 120 });
    expect(get("bpmnRef", "bpmnElementId")).toEqual({ name: "bpmnElementId", kind: "text", required: true, maxLength: 120 });
    expect(get("requirement", "targetValue")).toEqual({ name: "targetValue", kind: "text", maxLength: 120 });
    expect(get("requirement", "targetValue")!.required).toBeUndefined();
    expect(get("capability", "referenceModel")).toMatchObject({ kind: "collection", item: { kind: "text", pattern: "^[a-z][a-z0-9-]*(@[0-9]+)?$" }, minItems: 1, maxItems: 8 });
    expect(get("capability", "referenceModel")!.required).toBeUndefined();
    expect(get("dataEntity", "domainNamespace")).toEqual({ name: "domainNamespace", kind: "text", maxLength: 80 });
    expect(get("dataEntity", "domainNamespace")!.required).toBeUndefined();
    expect(get("actor", "role")).toEqual({ name: "role", kind: "text", maxLength: 400 });
    expect(get("actor", "role")!.required).toBeUndefined();
  });
  it("declares the K2 labels (repo verbatim archi@1, 4 new provisional)", () => {
    expect(ARCHI2_KINDS.filter((k) => ["system", "repo", "package", "actor"].includes((k as unknown as A)["id"])).map((k) => (k as unknown as A)["label"])).toEqual(["System", "Repository", "Package", "Actor"]);
    expect(ARCHI2_KINDS.filter((k) => ["actor", "bpmnRef", "dataEntity", "capability", "requirement"].includes((k as unknown as A)["id"])).map((k) => (k as unknown as A)["label"])).toEqual(["Actor", "BPMN ref", "Data entity", "Capability", "Requirement"]);
    for (const k of ARCHI2_KINDS) expect((k as unknown as A)["label"], (k as unknown as A)["id"]).toBeTypeOf("string");
  });
  it("binds the category key grammar on every kind", () => {
    for (const k of ARCHI2_KINDS) expect(get((k as unknown as A)["id"], "category")).toMatchObject({ minLength: 1, pattern: ARCHI2_KEY, patternName: "key" });
  });
  it("drops the archi@1 'proposed' lifecycle from every kind", () => {
    for (const k of ARCHI2_KINDS) expect(get((k as unknown as A)["id"], "lifecycle")!["values"]).toEqual(ARCHI2_LIFECYCLE);
  });
  it("declares only schema-sound attribute schemas (text minLength allowed, M3 §5.8)", () => {
    const SCALAR = ["text", "boolean", "date", "quantity", "enum", "reference"];
    const defects: string[] = [];
    for (const k of ARCHI2_KINDS) for (const a of (k as unknown as A)["attributes"] as A[]) {
      const at = `${(k as unknown as A)["id"]}.${a["name"]}`;
      if (a["kind"] === "collection" && !SCALAR.includes(a["item"]?.["kind"])) defects.push(`${at}:item ${a["item"]?.["kind"]}`);
      if (a["kind"] === "text" && a["pattern"] !== undefined && typeof a["patternName"] !== "string") defects.push(`${at}:pattern`);
      if (a["kind"] !== "text" && a["minLength"] !== undefined) defects.push(`${at}:minLength`);
      if (a["kind"] !== "quantity" && a["units"] !== undefined) defects.push(`${at}:units`);
    }
    expect(defects).toEqual([]);
  });
  it("keeps the runtime serviceModel to the 5 provisioned models", () => {
    expect(attrs("runtime").find((a) => a["name"] === "serviceModel")?.values).toEqual(["on-prem", "iaas", "caas", "paas", "faas"]);
  });
});
// K3: technology/physical/migration-control kinds (r4 §3.1-3.3).
describe("archi@2 kinds (K3)", () => {
  it("appends the 7 remaining kinds in source order, 21 total", () => {
    expect(ARCHI2_KINDS.map((k) => (k as unknown as A)["id"]).slice(14)).toEqual(["infraZone", "computeNode", "storageVolume", "networkLink", "facility", "migrationUnit", "controlPolicy"]);
    expect(ARCHI2_KINDS).toHaveLength(21);
  });
  it("declares 106 closed (kind, form) pairs, all form-required (r4 105 + D4 function)", () => {
    const pairs = ARCHI2_KINDS.reduce((n, k) => n + forms((k as unknown as A)["id"]).length, 0);
    expect(pairs).toBe(106);
    expect(pairs - forms("component").length).toBe(100);
  });
  it("declares the r4 §3.3 technology/physical/migration forms", () => {
    expect(forms("infraZone")).toEqual(["cloud-account", "cloud-project", "region", "az", "vpc", "k8s-cluster", "k8s-namespace", "mesh"]);
    expect(forms("computeNode")).toEqual(["workstation", "bare-metal", "vm", "k8s-node", "sandbox"]);
    expect(forms("storageVolume")).toEqual(["block-volume", "fs-share", "local-disk", "pvc", "snapshot-vault"]);
    expect(forms("networkLink")).toEqual(["vpc-peering", "vpn", "service-mesh-channel", "ingress", "dns-zone"]);
    expect(forms("facility")).toEqual(["datacenter", "office", "edge-site", "sovereign-zone"]);
    expect(forms("migrationUnit")).toEqual(["plateau", "gap", "work-package", "deliverable"]);
    expect(forms("controlPolicy")).toEqual(["backup", "dr", "retention", "patch", "security-gate"]);
  });
  it("flags the 3 new containers, 6 in total", () => {
    expect(ARCHI2_KINDS.filter((k) => (k as unknown as A)["container"] === true).map((k) => (k as unknown as A)["id"])).toEqual(["system", "repo", "package", "infraZone", "computeNode", "facility"]);
  });
  it("requires environment on the 7 deployable/infrastructure kinds only as a closed enum", () => {
    for (const id of ["runtime", "service", "store", "storageVolume", "computeNode", "infraZone", "networkLink"]) expect(get(id, "environment"), id).toEqual({ name: "environment", kind: "enum", values: ["dev", "test", "preprod", "prod"] });
    for (const id of ["component", "api", "artifact", "facility", "migrationUnit", "controlPolicy"]) expect(get(id, "environment"), id).toBeUndefined();
  });
  it("declares the K3 kind-specific required flags and bounds", () => {
    expect(get("infraZone", "provider")).toEqual({ name: "provider", kind: "text", required: true, maxLength: 80 });
    expect(get("infraZone", "tenancy")).toEqual({ name: "tenancy", kind: "enum", values: ["dedicated", "shared"] });
    expect(get("infraZone", "tenant")).toMatchObject({ kind: "text", pattern: ARCHI2_KEY, maxLength: 40 });
    expect(get("computeNode", "ephemeral")).toEqual({ name: "ephemeral", kind: "boolean", required: true });
    expect(get("computeNode", "serviceModel")).toMatchObject({ required: true, values: ["on-prem", "iaas", "caas"] });
    expect(get("storageVolume", "encrypted")).toEqual({ name: "encrypted", kind: "boolean", required: true });
    expect(get("facility", "countryCode")).toMatchObject({ kind: "text", required: true, pattern: "^[A-Z]{2}$" });
    expect(get("migrationUnit", "status")).toEqual({ name: "status", kind: "enum", required: true, values: ["baseline", "transition", "target"] });
  });
  it("keeps the D3/D4 scope off every new kind (8 managed kinds only)", () => {
    for (const id of ["infraZone", "computeNode", "storageVolume", "networkLink", "facility", "migrationUnit", "controlPolicy"]) for (const n of ["ownershipScope", "managingRepo", "repoKey", "vendorRef", "granularity", "qualifiedPath"]) expect(get(id, n), `${id}.${n}`).toBeUndefined();
  });
  it("keeps the K2 container scope set unchanged", () => {
    expect(ARCHI2_COMPONENT_SCOPE_KINDS).toEqual(["component", "runtime", "service", "api", "store", "system", "repo", "package"]);
  });
});
