// archi@2 kinds: commons + application kinds (r4 §3.2-3.3, D2-D4).
const KEY = "^[a-z][a-z0-9-]*$";
const REPO = "^[a-z0-9._-]+(/[a-z0-9._-]+)?$";
const VENDOR = "^(github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100}$";
const PATH = "^(?:[a-z0-9._-]+(?:/[a-z0-9._-]+)?|(?:github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100})( › [a-zA-Z0-9@._/-]+){1,4}$";
const text = (name: string, maxLength?: number, required = false) => ({ name, kind: "text" as const, ...(required ? { required: true } : {}), ...(maxLength === undefined ? {} : { maxLength }) });
// diagram-core requires a patternName beside every pattern (M3 §5.8).
const crafted = (name: string, pattern: string, maxLength: number) => ({ ...text(name, maxLength), pattern, patternName: "pattern" });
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
const MANAGING_REPO = crafted("managingRepo", REPO, 80);
const VENDOR_REF = crafted("vendorRef", VENDOR, 120);
const GRAN_OPT = enumeration("granularity", GRAN);
const GRAN_REQ = enumeration("granularity", GRAN, true);
const QUALIFIED_PATH = crafted("qualifiedPath", PATH, 160);
const REPO_KEY = crafted("repoKey", REPO, 80);
// K3: EntityRef grammar per r4 §3.2 (plateauIds row); gap collections and int fields per r4 §3.2-3.3.
const ENTITY = "^entity:[a-z][a-z0-9-]{0,39}$";
const ENTITY_REF = (name: string) => ({ name, kind: "text" as const, pattern: ENTITY, patternName: "pattern" });
const GAP_IDS = (name: string) => ({ name, kind: "collection" as const, item: { kind: "text" as const, pattern: ENTITY, patternName: "pattern" } });
const int = (name: string, min: number) => ({ name, kind: "quantity" as const, units: ["unit"], integer: true, min });
const bool = (name: string, required?: true) => (required ? { name, kind: "boolean" as const, required } : { name, kind: "boolean" as const });
const RAW = [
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
  { id: "artifact", label: "Artifact", attributes: [...common(true),
    enumeration("form", ["skill", "manifest", "schema", "config", "model-weights", "doc", "sbom"], true)] },
  { id: "system", label: "System", container: true, attributes: [
    ...common(true), enumeration("form", ["domain", "system", "subsystem"], true), OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_OPT,
    QUALIFIED_PATH, REF_MODEL, enumeration("registryType", ["npm", "github", "oci"])] },
  { id: "repo", label: "Repository", container: true, attributes: [
    ...common(true), enumeration("form", ["git", "monorepo"], true), OWNERSHIP_SCOPE, MANAGING_REPO, VENDOR_REF, GRAN_OPT, REPO_KEY,
    text("url", 200), QUALIFIED_PATH] },
  { id: "package", label: "Package", container: true, attributes: [
    ...common(true), enumeration("form", ["library", "plugin", "app", "container-image", "vm-image", "chart"], true), OWNERSHIP_SCOPE,
    MANAGING_REPO, VENDOR_REF, GRAN_OPT, QUALIFIED_PATH, text("version", 40, true), text("purl", 200)] },
  { id: "actor", label: "Actor", attributes: [...common(false), enumeration("form", ["human", "agent", "team", "org", "role"], true)] },
  { id: "bpmnRef", label: "BPMN ref", attributes: [
    ...common(true), enumeration("form", ["collaboration", "process", "task", "participant"], true), text("bpmnDocumentId", 120, true),
    text("bpmnElementId", 120, true)] },
  { id: "dataEntity", label: "Data entity", attributes: [...common(true),
    enumeration("form", ["business-object", "domain-entity", "event-payload", "master-data"], true), text("domainNamespace", 80)] },
  { id: "capability", label: "Capability", attributes: [...common(true), enumeration("form", ["domain", "technical"], true), REF_MODEL] },
  { id: "requirement", label: "Requirement", attributes: [...common(true),
    enumeration("form", ["functional", "slo", "compliance", "constraint"], true), text("targetValue", 120)] },
  { id: "infraZone", label: "Infra zone", container: true, attributes: [
    ...common(true), enumeration("form", ["cloud-account", "cloud-project", "region", "az", "vpc", "k8s-cluster", "k8s-namespace", "mesh"], true),
    enumeration("serviceModel", ["on-prem", "iaas", "caas", "paas", "saas"], true), text("provider", 80, true), enumeration("environment", ENVIRONMENT),
    crafted("tenant", KEY, 40), enumeration("tenancy", ["dedicated", "shared"])] },
  { id: "computeNode", label: "Compute node", container: true, attributes: [
    ...common(true), enumeration("form", ["workstation", "bare-metal", "vm", "k8s-node", "sandbox"], true),
    enumeration("serviceModel", ["on-prem", "iaas", "caas"], true), bool("ephemeral", true),
    enumeration("environment", ENVIRONMENT), text("os", 40)] },
  { id: "storageVolume", label: "Storage volume", attributes: [
    ...common(true), enumeration("form", ["block-volume", "fs-share", "local-disk", "pvc", "snapshot-vault"], true),
    enumeration("serviceModel", ["on-prem", "iaas", "caas", "paas"], true), bool("encrypted", true),
    enumeration("environment", ENVIRONMENT)] },
  { id: "networkLink", label: "Network link", attributes: [
    ...common(true), enumeration("form", ["vpc-peering", "vpn", "service-mesh-channel", "ingress", "dns-zone"], true),
    enumeration("serviceModel", ["on-prem", "iaas", "caas", "paas"], true), enumeration("environment", ENVIRONMENT)] },
  { id: "facility", label: "Facility", container: true, attributes: [
    ...common(true), enumeration("form", ["datacenter", "office", "edge-site", "sovereign-zone"], true),
    { name: "countryCode", kind: "text" as const, required: true, pattern: "^[A-Z]{2}$", patternName: "pattern" }] },
  { id: "migrationUnit", label: "Migration unit", attributes: [
    ...common(true), enumeration("form", ["plateau", "gap", "work-package", "deliverable"], true),
    enumeration("status", ["baseline", "transition", "target"], true), int("order", 0), text("targetDate", 20),
    ENTITY_REF("fromPlateau"), ENTITY_REF("toPlateau"), GAP_IDS("addedIds"), GAP_IDS("removedIds"), text("trackItemId", 40)] },
  { id: "controlPolicy", label: "Control policy", attributes: [
    ...common(true), enumeration("form", ["backup", "dr", "retention", "patch", "security-gate"], true),
    int("rpoMinutes", 0), int("rtoMinutes", 0), ENTITY_REF("targetVaultRef"), text("scheduleCron", 60),
    enumeration("encryption", ["aes256", "kms"]), bool("immutableLock"), int("restoreTestedDays", 1),
    enumeration("failoverMode", ["active-passive", "active-active", "pilot-light", "backup-restore"]), ENTITY_REF("secondaryZoneRef"),
    enumeration("dataClass", DATA_CLASS), int("ttlDays", 1), enumeration("erasureMethod", ["crypto-shred", "hard-delete", "anonymize"]),
    ENTITY_REF("archivalStoreRef"), enumeration("maxCveSeverity", ["none", "low", "medium"]), int("maxPatchLagDays", 1),
    text("maintenanceWindowCron", 60), enumeration("rebootStrategy", ["rolling", "immutable-redeploy", "livepatch"]), text("gateRule", 120)] },
];
// Copy every attribute once: no object is shared between rows (mutating readers).
export const ARCHI2_KINDS = RAW.map((k) => ({ ...k, attributes: k.attributes.map((a) => ({ ...a })) }));

// D3/D4 scope (ownership, granularity, path) applies solely to the 8 managed kinds (ENGRAM §2.1 D3).
export const ARCHI2_CONTAINER_KINDS = ["system", "repo", "package"] as const;
export const ARCHI2_COMPONENT_SCOPE_KINDS = ["component", "runtime", "service", "api", "store", "system", "repo", "package"] as const;

// The 6 architectural layers (r4 §3.1): a partition of the 21 kinds, in layer order.
export const ARCHI2_LAYERS = ["strategy", "process-data", "application", "technology", "physical", "migration-control"] as const;
export const ARCHI2_LAYER_KINDS: Readonly<Record<(typeof ARCHI2_LAYERS)[number], readonly string[]>> = {
  strategy: ["capability", "requirement"],
  "process-data": ["actor", "bpmnRef", "dataEntity"],
  application: ["system", "repo", "package", "component", "runtime", "service", "api", "store", "artifact"],
  technology: ["infraZone", "computeNode", "storageVolume", "networkLink"],
  physical: ["facility"],
  "migration-control": ["migrationUnit", "controlPolicy"],
};
