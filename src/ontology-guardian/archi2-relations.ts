// archi@2 relations + 151-triple matrix (r4 §3.4, D6, DEC-E5).
const DATA_PAYLOAD = { name: "dataPayload", kind: "text" as const, required: true, minLength: 2, maxLength: 80 };
const DATA_ENTITY_REF = { name: "dataEntityRef", kind: "text" as const };
const MODE = { name: "mode", kind: "enum" as const, values: ["read", "append", "write"], required: true };
const PROTOCOL = { name: "protocol", kind: "enum" as const, values: ["http-rest", "grpc", "mcp-stdio", "mcp-sse", "mcp-streamable-http", "graphql", "websocket", "amqp", "kafka", "ipc-unix", "in-proc", "cli-exec"], required: true };
const INTERACTION_MODE = { name: "interactionMode", kind: "enum" as const, values: ["sync-request-reply", "async-event", "async-queue", "bidirectional-stream", "poll"] };
const CRITICALITY = { name: "criticality", kind: "enum" as const, values: ["tier-0-mission-critical", "tier-1-business-critical", "tier-2-operational", "tier-3-best-effort"] };
const DATA_CLASS = { name: "dataClass", kind: "enum" as const, values: ["public", "internal", "confidential", "pii-restricted", "secret-credentials"] };
const AUTH_AND_TRUST = { name: "authAndTrust", kind: "enum" as const, values: ["none", "mtls", "oauth2-jwt", "api-key", "h2a-signed-mandate", "host-local-uid"] };
const FLOW_ATTRS = [DATA_PAYLOAD, DATA_ENTITY_REF];
const S2S_ATTRS = [PROTOCOL, INTERACTION_MODE, CRITICALITY, DATA_CLASS, AUTH_AND_TRUST];
export const ARCHI2_RELATIONS: readonly (readonly [string, readonly string[], readonly string[], string | null, readonly Record<string, unknown>[]])[] = [
  ["partOf", ["system", "repo", "package", "artifact", "component", "runtime", "service", "api", "store", "dataEntity", "infraZone", "computeNode"], ["system", "package", "component", "dataEntity", "infraZone", "facility"], "archi2-composition", []],
  ["managedIn", ["system", "package", "component", "runtime", "service", "api", "store", "artifact", "controlPolicy"], ["repo"], "archi2-source", []],
  ["ownedBy", ["component", "runtime", "service", "api", "store", "artifact", "system", "repo", "package", "bpmnRef", "dataEntity", "capability", "requirement", "infraZone", "computeNode", "storageVolume", "networkLink", "facility", "migrationUnit", "controlPolicy"], ["actor"], "archi2-ownership", []],
  ["deployedAs", ["package"], ["runtime", "service"], null, []],
  ["documents", ["artifact"], ["runtime", "api", "component", "package", "system", "service"], null, []],
  ["executes", ["runtime"], ["component"], null, []],
  ["realizesService", ["runtime", "service", "system"], ["service", "capability"], null, []],
  ["loads", ["runtime", "service", "component"], ["artifact"], null, []],
  ["exposesApi", ["service", "runtime"], ["api"], null, []],
  ["calls", ["actor", "runtime", "service", "component"], ["api", "service"], null, [...S2S_ATTRS, ...FLOW_ATTRS]],
  ["routesTo", ["api", "service"], ["service", "api", "runtime"], null, [...S2S_ATTRS, ...FLOW_ATTRS]],
  ["invokes", ["actor", "runtime", "service", "component"], ["runtime"], null, []],
  ["uses", ["actor"], ["system", "service"], null, []],
  ["accesses", ["runtime", "service", "component"], ["store"], null, [MODE, ...FLOW_ATTRS]],
  ["replicatesTo", ["store", "storageVolume", "service"], ["store", "storageVolume", "service"], null, FLOW_ATTRS],
  ["hostedOn", ["runtime", "service", "store", "storageVolume", "computeNode", "infraZone"], ["computeNode", "infraZone", "facility"], "archi2-deployment", []],
  ["backedByVolume", ["store", "computeNode"], ["storageVolume"], null, []],
  ["connectedVia", ["infraZone", "computeNode"], ["networkLink"], null, []],
  ["dependsOn", ["package", "service", "runtime", "component", "infraZone"], ["package", "service", "api", "infraZone"], null, []],
  ["operates", ["actor", "system", "service"], ["service", "infraZone", "computeNode"], null, []],
  ["governedBy", ["store", "computeNode", "storageVolume", "service", "runtime", "infraZone", "package", "controlPolicy"], ["controlPolicy", "requirement"], null, []],
  ["realizesPlateau", ["migrationUnit", "service", "computeNode", "store"], ["migrationUnit"], null, []],
  ["realizesMigration", ["migrationUnit"], ["migrationUnit"], null, []],
  ["automatedBy", ["bpmnRef"], ["service", "api", "runtime"], null, []],
  ["performedBy", ["bpmnRef"], ["actor"], null, []],
  ["persistsIn", ["bpmnRef"], ["store", "artifact"], null, []],
  ["representsEntity", ["store", "bpmnRef", "api"], ["dataEntity"], null, []],
  ["syncsIdentity", ["service"], ["service"], null, FLOW_ATTRS],
  ["restoresFrom", ["store", "storageVolume"], ["storageVolume"], null, FLOW_ATTRS],
  ["promotesTo", ["runtime", "service"], ["runtime", "service"], null, []],
];
const PAIRS: Record<string, readonly (readonly [string, string])[]> = {
  partOf: [["system", "system"], ["repo", "system"], ["package", "system"], ["runtime", "system"],
    ["service", "system"], ["api", "system"], ["store", "system"], ["package", "package"],
    ["artifact", "package"], ["component", "component"], ["component", "package"], ["dataEntity", "dataEntity"],
    ["infraZone", "infraZone"], ["computeNode", "infraZone"], ["computeNode", "facility"], ["infraZone", "facility"]],
  hostedOn: [["runtime", "computeNode"], ["runtime", "infraZone"], ["service", "computeNode"], ["service", "infraZone"],
    ["store", "computeNode"], ["store", "infraZone"], ["storageVolume", "computeNode"], ["storageVolume", "infraZone"],
    ["computeNode", "computeNode"], ["computeNode", "infraZone"], ["computeNode", "facility"], ["infraZone", "infraZone"], ["infraZone", "facility"]],
  dependsOn: [["package", "package"], ["service", "service"], ["component", "component"], ["service", "api"],
    ["runtime", "api"], ["runtime", "package"], ["component", "package"], ["runtime", "service"], ["infraZone", "infraZone"]],
  realizesService: [["runtime", "service"], ["service", "capability"], ["system", "capability"]],
  replicatesTo: [["store", "store"], ["storageVolume", "storageVolume"], ["service", "service"]],
  governedBy: [["store", "controlPolicy"], ["computeNode", "controlPolicy"], ["storageVolume", "controlPolicy"], ["service", "controlPolicy"],
    ["runtime", "controlPolicy"], ["infraZone", "controlPolicy"], ["package", "controlPolicy"], ["service", "requirement"], ["controlPolicy", "requirement"]],
  promotesTo: [["runtime", "runtime"], ["service", "service"]],
};
// Explicit pairs where r4 §3.4 constrains the matrix (7 relations); S×T otherwise.
export const ARCHI2_TUPLES = ARCHI2_RELATIONS.flatMap(([id, S, T]) =>
  (PAIRS[id] ?? S.flatMap((s) => T.map((t) => [s, t] as const))).map(([sourceType, targetType]) => ({ relationType: id, sourceType, targetType })));
