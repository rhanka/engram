// archi@2 kinds: commons + application kinds (r4 §3.2-3.3, D2-D4).
const KEY = "^[a-z][a-z0-9-]*$";
const REPO = "^[a-z0-9._-]+(/[a-z0-9._-]+)?$";
const VENDOR = "^(github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100}$";
const PATH = "^(?:[a-z0-9._-]+(?:/[a-z0-9._-]+)?|(?:github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100})( › [a-zA-Z0-9@._/-]+){1,4}$";
const text = (name: string, maxLength?: number, required = false) => ({ name, kind: "text" as const, ...(required ? { required: true } : {}), ...(maxLength === undefined ? {} : { maxLength }) });
const enumeration = (name: string, values: readonly string[], required = false) => ({ name, kind: "enum" as const, values: [...values], ...(required ? { required: true } : {}) });
export const ARCHI2_LIFECYCLE = ["current", "new", "changed", "transitional", "deprecated", "retired"] as const;
const EVIDENCE = { name: "evidence", kind: "collection" as const, required: true, item: { kind: "text" as const, maxLength: 200 }, minItems: 1, maxItems: 8 };
const CATEGORY = { name: "category", kind: "text" as const, minLength: 1, maxLength: 40, pattern: KEY, patternName: "key" };
const EXTERNAL = { name: "externalVendor", kind: "boolean" as const };
const PLATEAU = { name: "plateauIds", kind: "collection" as const, item: { kind: "text" as const, pattern: "^entity:[a-z][a-z0-9-]{0,39}$" }, minItems: 1, maxItems: 16 };
const OTEL = { name: "otel", kind: "collection" as const, item: { kind: "text" as const, pattern: "^[a-z0-9._-]+=[ -~]{1,160}$" }, maxItems: 16 };
const REF_MODEL = { name: "referenceModel", kind: "collection" as const, item: { kind: "text" as const, pattern: "^[a-z][a-z0-9-]*(@[0-9]+)?$" }, minItems: 1, maxItems: 8 };
const ENVIRONMENT = ["dev", "test", "preprod", "prod"];
const DATA_CLASS = ["public", "internal", "confidential", "pii-restricted", "secret-credentials"];
const common = (roleRequired: boolean) => [text("name", 200, true), text("shortName", 40), text("role", 400, roleRequired), enumeration("lifecycle", ARCHI2_LIFECYCLE, true), EXTERNAL, PLATEAU, OTEL, EVIDENCE, CATEGORY];
const GRAN = ["system", "repo", "package", "lib", "module", "function"];
const OWNERSHIP_SCOPE = enumeration("ownershipScope", ["this-repo", "other-repo", "third-party"]);
const MANAGING_REPO = { name: "managingRepo", kind: "text" as const, maxLength: 80, pattern: REPO };
const VENDOR_REF = { name: "vendorRef", kind: "text" as const, maxLength: 120, pattern: VENDOR };
const GRAN_OPT = enumeration("granularity", GRAN);
const GRAN_REQ = enumeration("granularity", GRAN, true);
const QUALIFIED_PATH = { name: "qualifiedPath", kind: "text" as const, maxLength: 160, pattern: PATH };
const REPO_KEY = { name: "repoKey", kind: "text" as const, maxLength: 80, pattern: REPO };
export const ARCHI2_KINDS = [
  { id: "component", label: "Component", attributes: [
    ...common(true), enumeration("form", ["module", "guard", "adapter", "controller", "engine", "function"], true),
    OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_OPT, QUALIFIED_PATH, REF_MODEL] },
  { id: "runtime", label: "Runtime", attributes: [
    ...common(true), enumeration("form", ["cli", "daemon", "job", "hook", "worker"], true),
    OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_REQ, QUALIFIED_PATH, enumeration("packaging", ["process", "container", "pod", "function"], true),
    enumeration("serviceModel", ["on-prem", "iaas", "caas", "paas", "faas"], true), enumeration("environment", ENVIRONMENT), { name: "replicas", kind: "quantity" as const, units: ["unit"], integer: true, min: 1 }] },
  { id: "service", label: "Service", attributes: [
    ...common(true), enumeration("form", ["backend", "mcp-server", "gateway", "registry", "broker", "llm-inference"], true),
    OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_REQ, QUALIFIED_PATH, enumeration("serviceModel", ["on-prem", "caas", "paas", "faas", "saas"], true),
    enumeration("environment", ENVIRONMENT), REF_MODEL] },
  { id: "api", label: "API", attributes: [
    ...common(true), enumeration("form", ["http", "grpc", "mcp", "graphql", "ws", "cli", "event-topic", "sdk"], true),
    OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_REQ, QUALIFIED_PATH, enumeration("access", ["read-only", "read-write"], true),
    enumeration("authScheme", ["none", "mtls", "oauth2-jwt", "api-key", "h2a-signed-mandate", "host-local-uid"], true), text("specRef", 200)] },
  { id: "store", label: "Store", attributes: [
    ...common(true), enumeration("form", ["database", "graph", "object-store", "queue", "cache", "file", "jsonl", "secret-store"], true),
    OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_REQ, QUALIFIED_PATH, enumeration("writerPolicy", ["single-writer", "multi-writer"], true),
    enumeration("dataClass", DATA_CLASS, true), enumeration("serviceModel", ["on-prem", "iaas", "caas", "paas", "saas"], true), enumeration("environment", ENVIRONMENT)] },
  { id: "artifact", label: "Artifact", attributes: [
    ...common(true), enumeration("form", ["skill", "manifest", "schema", "config", "model-weights", "doc", "sbom"], true)] },
];
