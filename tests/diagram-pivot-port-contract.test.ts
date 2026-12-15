import { describe, expect, it } from "vitest";
import * as publishedEntry from "../src/diagram-pivot/codecs.js";
import {
  CHANGE_LIST_FORMAT,
  CODEC_CONTRACTS,
  CODEC_DIAGNOSTIC_KINDS,
  CODEC_DIAGNOSTICS,
  CODEC_DIRECTIONS,
  CODEC_IDS,
  CODEC_PORT_CONTRACT,
  CODEC_REQUEST_FORMAT,
  CODEC_REQUEST_SCHEMA,
  CREATE_CAPABILITIES,
  DESCRIPTOR_FIELDS,
  DIAGRAM_FIELDS,
  DIAGRAM_REQUIRED,
  EFFECT_METHOD,
  EFFECTS,
  GRAPHICAL_CLASSES,
  HTTP_METHODS,
  OUTCOMES,
  PIVOT_CLASSES,
  PULL_PAGE_BOUND,
  RANK_FIELDS,
  RANK_RULES,
  RANKS_RULES,
  REQUEST_FIELDS,
  REQUEST_REQUIRED,
  RESOLUTIONS,
  RESULT_FIELDS,
  STATE_FIELDS,
  checkPlan,
  checkPullPages,
  checkResults,
  codecKindOf,
  compareCodePoints,
  createCodecRegistry,
  listCodecs,
  registerCodec,
  resolveCodec,
  validateCodecRequest,
} from "../src/diagram-pivot/codecs.js";
import type {
  CodecOperation,
  DeferredOperation,
  OpResult,
  RankRule,
  RanksRule,
  Refused,
} from "../src/diagram-pivot/codecs.js";

// RED `codec-port-contract` (NOTE-diagram-pivot.r4.md §4, r5 §4, ERRATUM-r5.1):
// the published schema and the runtime validator accept exactly the same
// fixtures, one explicit contract; an unknown field is refused; the closed
// diagnostic inventory is the notes' and nothing else; a plan and a delivery are
// checked against closed shapes; a pull that would never end is refused.
// Contract ids stay 0.x (owner rule 12/12).

interface MutableDiagram {
  envelope?: unknown;
  frame?: string;
  ranks?: unknown;
  shapes?: unknown;
  readonly [field: string]: unknown;
}

interface MutableState {
  codec?: unknown;
  version?: unknown;
  payload?: unknown;
  digest?: unknown;
  readonly [field: string]: unknown;
}

interface MutableRequest {
  codec?: unknown;
  strict?: unknown;
  state?: unknown;
  diagrams?: Record<string, MutableDiagram> | unknown;
  readonly [field: string]: unknown;
}

function planId(seed: string): string {
  return `op1${seed.padEnd(26, "a").slice(0, 26)}`;
}

function keyOf(seed: string): string {
  return `ik1${seed.padEnd(26, "b").slice(0, 26)}`;
}

function operation(overrides: Partial<CodecOperation> = {}): CodecOperation {
  return {
    opId: planId("b"),
    effect: "create",
    method: "POST",
    path: "/widgets",
    body: { label: "planted" },
    idempotencyKey: keyOf("c"),
    dependsOn: [],
    batchable: false,
    ...overrides,
  };
}

function deferred(overrides: Partial<DeferredOperation> = {}): DeferredOperation {
  return { opId: planId("d"), effect: "read", dependsOn: [], ...overrides };
}

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

function refusedPath(result: unknown): string {
  return refusalOf(result).diagnostics[0]!.path ?? "";
}

function validRequest(): MutableRequest {
  return {
    codec: "carrier-json",
    strict: false,
    diagrams: {
      "section-a": {
        envelope: { format: "engram.envelope/0.1" },
        frame: "engram-scene-px/1",
        ranks: [],
        shapes: { shapes: [] },
      },
    },
  };
}

function diagramOf(request: MutableRequest): MutableDiagram {
  const diagrams = request.diagrams as Record<string, MutableDiagram>;
  const section = diagrams["section-a"];
  if (!section) throw new Error("planted fixture lost its section");
  return section;
}

function validState(): MutableState {
  return { codec: "carrier-json", version: "0.1.0", payload: "{}", digest: "a".repeat(64) };
}

// A minimal evaluator for the keywords the published schema uses, so the
// structural half of the contract is checked, not its field names.
type SchemaNode = { readonly [keyword: string]: unknown };

function schemaAccepts(schema: SchemaNode | boolean, value: unknown): boolean {
  if (schema === true) return true;
  if (schema === false) return false;
  const type = schema.type;
  if (type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    for (const field of (schema.required as readonly string[] | undefined) ?? []) {
      // As Ajv reads it: a property set to undefined is absent.
      if (!Object.hasOwn(record, field) || record[field] === undefined) return false;
    }
    if (schema.minProperties !== undefined && Object.keys(record).length < (schema.minProperties as number)) {
      return false;
    }
    const properties = (schema.properties as Record<string, SchemaNode> | undefined) ?? {};
    const additional = schema.additionalProperties ?? true;
    for (const [key, nested] of Object.entries(record)) {
      if (Object.hasOwn(properties, key)) {
        if (!schemaAccepts(properties[key]!, nested)) return false;
      } else if (additional === false) return false;
      else if (additional !== true && !schemaAccepts(additional as SchemaNode, nested)) return false;
    }
    return true;
  }
  if (type === "string") {
    return typeof value === "string"
      && (schema.minLength === undefined || value.length >= (schema.minLength as number))
      && (schema.pattern === undefined || new RegExp(schema.pattern as string).test(value));
  }
  if (type === "integer") {
    return Number.isInteger(value) && (schema.minimum === undefined || (value as number) >= (schema.minimum as number));
  }
  if (type === "boolean") return typeof value === "boolean";
  if (type === "array") {
    if (!Array.isArray(value)) return false;
    if (schema.uniqueItems === true && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
      return false;
    }
    return schema.items === undefined || value.every((item) => schemaAccepts(schema.items as SchemaNode, item));
  }
  return true;
}

interface Fixture {
  readonly name: string;
  readonly value: unknown;
  readonly verdict: "ok" | "refused";
  /** A rule the schema cannot state: it accepts, the validator applies it. */
  readonly rankRule?: RankRule;
  readonly ranksRule?: RanksRule;
}

function requestFixtures(): Fixture[] {
  const withField = (request: MutableRequest, field: string): MutableRequest =>
    ({ ...request, [field]: true }) as MutableRequest;
  const withDiagram = (patch: (diagram: MutableDiagram) => void): MutableRequest => {
    const request = validRequest();
    patch(diagramOf(request));
    return request;
  };
  const withRanks = (ranks: unknown): MutableRequest => withDiagram((diagram) => { diagram.ranks = ranks; });
  const withState = (state: unknown): MutableRequest => ({ ...validRequest(), state });
  const rank = (recordRef: string, live: unknown, highWater: unknown): unknown =>
    ({ recordRef, live, highWater });

  return [
    { name: "the valid request", value: validRequest(), verdict: "ok" },
    { name: "a valid prior state", value: withState(validState()), verdict: "ok" },
    { name: "explicit strict", value: { ...validRequest(), strict: true }, verdict: "ok" },
    { name: "a retired rank", value: withRanks([rank("ent-1", [0, 2], 2)]), verdict: "ok" },
    { name: "a second section", value: { ...validRequest(), diagrams: { ...(validRequest().diagrams as Record<string, MutableDiagram>), "section-b": { envelope: {}, frame: "f", ranks: [] } } }, verdict: "ok" },

    { name: "null", value: null, verdict: "refused" },
    { name: "an array", value: [], verdict: "refused" },
    { name: "no diagrams", value: { codec: "carrier-json" }, verdict: "refused" },
    { name: "empty diagrams", value: { codec: "carrier-json", diagrams: {} }, verdict: "refused" },
    { name: "a blank codec", value: { ...validRequest(), codec: "   " }, verdict: "refused" },
    { name: "an empty codec", value: { ...validRequest(), codec: "" }, verdict: "refused" },
    { name: "a numeric codec", value: { ...validRequest(), codec: 42 }, verdict: "refused" },
    { name: "a non-boolean strict", value: { ...validRequest(), strict: "yes" }, verdict: "refused" },
    { name: "strict set to undefined", value: { ...validRequest(), strict: undefined }, verdict: "refused" },
    { name: "an unknown request field", value: withField(validRequest(), "strictness"), verdict: "refused" },
    { name: "a non-record diagrams", value: { ...validRequest(), diagrams: [] }, verdict: "refused" },
    { name: "a non-record diagram", value: { ...validRequest(), diagrams: { "section-a": "x" } }, verdict: "refused" },
    { name: "a diagram without envelope", value: withDiagram((d) => { delete d.envelope; }), verdict: "refused" },
    { name: "an envelope set to undefined", value: withDiagram((d) => { d.envelope = undefined; }), verdict: "refused" },
    { name: "a diagram without frame", value: withDiagram((d) => { delete d.frame; }), verdict: "refused" },
    { name: "a diagram without ranks", value: withDiagram((d) => { delete d.ranks; }), verdict: "refused" },
    { name: "an empty frame", value: withDiagram((d) => { d.frame = ""; }), verdict: "refused" },
    { name: "a numeric frame", value: withDiagram((d) => { (d as Record<string, unknown>).frame = 42; }), verdict: "refused" },
    { name: "an unknown diagram field", value: withDiagram((d) => { (d as Record<string, unknown>).composition = {}; }), verdict: "refused" },
    { name: "a non-array ranks", value: withRanks(42), verdict: "refused" },
    { name: "a non-record rank", value: withRanks(["ent-1"]), verdict: "refused" },
    { name: "an unknown rank field", value: withRanks([{ recordRef: "ent-1", live: [0, 2], highWater: 2, retired: true }]), verdict: "refused" },
    { name: "an empty recordRef", value: withRanks([rank("", [0, 2], 2)]), verdict: "refused" },
    { name: "a numeric recordRef", value: withRanks([rank(42 as never, [0, 2], 2)]), verdict: "refused" },
    { name: "a rank without live", value: withRanks([{ recordRef: "ent-1", highWater: 2 }]), verdict: "refused" },
    { name: "a rank without highWater", value: withRanks([{ recordRef: "ent-1", live: [0, 2] }]), verdict: "refused" },
    { name: "a non-array live", value: withRanks([rank("ent-1", 0, 2)]), verdict: "refused" },
    { name: "a negative live rank", value: withRanks([rank("ent-1", [-1, 0], 0)]), verdict: "refused" },
    { name: "a repeated live rank", value: withRanks([rank("ent-1", [0, 0], 0)]), verdict: "refused" },
    { name: "a fractional live rank", value: withRanks([rank("ent-1", [0, 1.5], 2)]), verdict: "refused" },
    { name: "a highWater below -1", value: withRanks([rank("ent-1", [], -2)]), verdict: "refused" },
    { name: "a fractional highWater", value: withRanks([rank("ent-1", [], 0.5)]), verdict: "refused" },
    { name: "a non-record state", value: withState([]), verdict: "refused" },
    { name: "a prior state set to undefined", value: withState(undefined), verdict: "refused" },
    { name: "a state without its digest", value: withState({ codec: "c", version: "1", payload: "{}" }), verdict: "refused" },
    { name: "a state with an unknown field", value: withState({ ...validState(), run: "r" }), verdict: "refused" },
    { name: "a malformed state digest", value: withState({ ...validState(), digest: "zz" }), verdict: "refused" },
    { name: "a numeric state payload", value: withState({ ...validState(), payload: 42 }), verdict: "refused" },
    { name: "an empty state version", value: withState({ ...validState(), version: "" }), verdict: "refused" },

    { name: "descending live ranks", value: withRanks([rank("ent-1", [1, 0], 1)]), verdict: "refused", rankRule: "ascending" },
    { name: "a highWater under a live rank", value: withRanks([rank("ent-1", [0, 1], 0)]), verdict: "refused", rankRule: "high-water-covers" },
    { name: "the default rank entry", value: withRanks([rank("ent-1", [0], 0)]), verdict: "refused", rankRule: "default-omitted" },
    { name: "ranks out of recordRef order", value: withRanks([rank("ent-2", [0, 1], 1), rank("ent-1", [0, 1], 1)]), verdict: "refused", ranksRule: "ordered-by-record-ref" },
  ];
}

describe("codec-port-contract: contract identifiers stay 0.x", () => {
  it("publishes 0.x semver ids only", () => {
    const ids = [CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CHANGE_LIST_FORMAT];
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ids) expect(id).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+(\.\d+)?$/);
    expect(CODEC_PORT_CONTRACT).toBe("engram.codec-port/0.1");
    expect(CODEC_REQUEST_FORMAT).toBe("engram.codec-request/0.1");
    expect(CHANGE_LIST_FORMAT).toBe("engram.diagram-change-list/0.2.0");
  });

  it("carries one frozen contract map naming the same three ids", () => {
    expect(Object.isFrozen(CODEC_CONTRACTS)).toBe(true);
    expect(new Set(Object.values(CODEC_CONTRACTS)))
      .toEqual(new Set([CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CHANGE_LIST_FORMAT]));
    for (const id of Object.values(CODEC_CONTRACTS)) expect(id).not.toMatch(/\/[1-9]\d*$/);
  });

  it("declares the closed built-in codec ids of r5 §4.1", () => {
    expect(Object.isFrozen(CODEC_IDS)).toBe(true);
    expect([...CODEC_IDS].sort()).toEqual([
      "carrier-json",
      "drawio",
      "mural",
      "mural-import",
      "oef",
      "office-svg",
      "pptx",
      "xmi",
    ]);
  });
});

// r3 §2 verbatim, then every code r4 §3, r5 §2.2/§2.6/§5.1/§5.2 and
// ERRATUM-r5.1 B3/M1 name, then `codec-duplicate` and `codec-plan-invalid`,
// then the three loss codes — each ratified `refused` by the conductor
// (RULINGS-conductor-pivot.md, E1 r1 and E2 port). This table is the inventory:
// `codes.ts` publishes it unchanged, and an addition needs a ruling, not a test
// edit.
const INVENTORY: ReadonlyArray<readonly [string, string]> = [
  ["codec-unknown", "refused"],
  ["codec-contract-unsupported", "refused"],
  ["codec-kind-mismatch", "refused"],
  ["codec-frame-unsupported", "refused"],
  ["codec-input-missing", "refused"],
  ["codec-input-invalid", "refused"],
  ["graph-codec-out-of-scope", "refused"],
  ["codec-strict", "refused"],
  ["codec-content-unfit", "refused"],
  ["codec-state-invalid", "refused"],
  ["codec-state-version", "refused"],
  ["codec-read-too-large", "refused"],
  ["codec-read-too-deep", "refused"],
  ["codec-read-too-many", "refused"],
  ["codec-read-ratio", "refused"],
  ["codec-read-forbidden", "refused"],
  ["codec-read-malformed", "refused"],
  ["codec-projection-incomplete", "refused"],
  ["codec-occurrence-repeated", "refused"],
  ["codec-occurrence-unresolved", "refused"],
  ["codec-key-collision", "refused"],
  ["codec-run-reused", "refused"],
  ["codec-result-foreign", "refused"],
  ["codec-duplicate", "refused"],
  ["codec-plan-invalid", "refused"],
  ["codec-loss-missing", "refused"],
  ["codec-loss-repeated", "refused"],
  ["codec-loss-stray", "refused"],
  ["codec-pivot-downgrade-loss", "refused"],
  ["codec-nesting-missing-relation", "refused"],
  ["codec-nesting-invalid-relation", "refused"],
  ["codec-nesting-ambiguous-relation", "refused"],
  ["codec-nesting-invalid-tree", "refused"],
  ["codec-metadata-unknown-field", "refused"],
  ["codec-metadata-invalid-value", "refused"],
  ["codec-metadata-tagged-unmapped", "refused"],
  ["codec-metadata-provenance-missing", "refused"],
  ["codec-metadata-subject-unresolved", "refused"],
  ["codec-metadata-subject-duplicate", "refused"],
  ["codec-metadata-kind-mismatch", "refused"],
  ["codec-metadata-oversize", "refused"],
  ["codec-metadata-downgrade-loss", "refused"],
  ["codec-metadata-binding-opaque", "refused"],
  ["codec-metadata-guid-leaked", "refused"],
  ["codec-carrier-missing", "unverified"],
  ["codec-carrier-mismatch", "unverified"],
  ["codec-binding-missing", "unverified"],
  ["codec-instance-indistinct", "unverified"],
  ["codec-binding-conflict", "unverified"],
  ["codec-metadata-conflict", "unverified"],
  ["codec-carrier-conflict", "changed"],
  ["codec-result-unknown-op", "blocked"],
  ["codec-adoption-ambiguous", "blocked"],
  ["codec-remote-drift", "blocked"],
  ["codec-result-conflict", "blocked"],
  ["codec-outcome-unresolved", "blocked"],
  ["codec-pull-loop", "blocked"],
  ["codec-change-contradiction", "blocked"],
];

describe("codec-port-contract: closed diagnostic inventory", () => {
  it("publishes exactly the ratified codes and kinds, in order", () => {
    expect(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind])).toEqual(INVENTORY.map(([code, kind]) => [code, kind]));
    expect(CODEC_DIAGNOSTICS).toHaveLength(58);
  });

  it("holds the two codes E1 raises, each refused", () => {
    const published = new Map<string, string>(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]));
    for (const code of ["codec-duplicate", "codec-plan-invalid"] as const) {
      expect(published.get(code)).toBe("refused");
      expect(codecKindOf(code)).toBe("refused");
    }
  });

  it("holds the three loss codes E2 raises, each refused and distinct", () => {
    const published = new Map<string, string>(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]));
    for (const code of ["codec-loss-missing", "codec-loss-repeated", "codec-loss-stray"] as const) {
      expect(published.get(code)).toBe("refused");
      expect(codecKindOf(code)).toBe("refused");
    }
    // A loss keeps its own code: none of the three is the projection or the
    // content refusal the port borrowed before ratification.
    expect(published.get("codec-projection-incomplete")).toBe("refused");
    expect(published.get("codec-content-unfit")).toBe("refused");
  });

  it("freezes each entry and derives its kind from the entry itself", () => {
    expect(Object.isFrozen(CODEC_DIAGNOSTICS)).toBe(true);
    for (const entry of CODEC_DIAGNOSTICS) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(codecKindOf(entry.code)).toBe(entry.kind);
      expect(() => {
        (entry as unknown as { kind: string }).kind = "changed";
      }).toThrow(TypeError);
    }
  });

  it("names the four kinds once each, with no duplicate code", () => {
    expect([...CODEC_DIAGNOSTIC_KINDS]).toEqual(["refused", "unverified", "changed", "blocked"]);
    for (const kind of CODEC_DIAGNOSTIC_KINDS) {
      expect(CODEC_DIAGNOSTICS.some((entry) => entry.kind === kind)).toBe(true);
    }
    const codes = CODEC_DIAGNOSTICS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^(codec|graph-codec)-[a-z0-9-]+$/);
  });

  it("refuses an unlisted code by name instead of inventing a kind", () => {
    expect(() => codecKindOf("codec-invented" as never)).toThrow(/unlisted codec diagnostic code: codec-invented/);
  });
});

describe("codec-port-contract: one explicit request contract", () => {
  const diagramSchema = CODEC_REQUEST_SCHEMA.properties.diagrams.additionalProperties;

  it("shares its id with the request contract", () => {
    expect(CODEC_REQUEST_SCHEMA.$id).toBe(CODEC_REQUEST_FORMAT);
    expect(CODEC_REQUEST_SCHEMA.$id).toMatch(/\/0\.\d+$/);
  });

  it("declares exactly the validated fields at every level", () => {
    expect(Object.keys(CODEC_REQUEST_SCHEMA.properties).sort()).toEqual([...REQUEST_FIELDS].sort());
    expect(Object.keys(diagramSchema.properties).sort()).toEqual([...DIAGRAM_FIELDS].sort());
    expect(Object.keys(diagramSchema.properties.ranks.items.properties).sort()).toEqual([...RANK_FIELDS].sort());
    expect(Object.keys(CODEC_REQUEST_SCHEMA.properties.state.properties).sort()).toEqual([...STATE_FIELDS].sort());
    expect(CODEC_REQUEST_SCHEMA.additionalProperties).toBe(false);
    expect(diagramSchema.additionalProperties).toBe(false);
    expect(diagramSchema.properties.ranks.items.additionalProperties).toBe(false);
    expect(CODEC_REQUEST_SCHEMA.properties.state.additionalProperties).toBe(false);
    expect(DESCRIPTOR_FIELDS).toHaveLength(new Set(DESCRIPTOR_FIELDS).size);
  });

  it("requires codec and diagrams, and envelope, frame, ranks", () => {
    expect([...CODEC_REQUEST_SCHEMA.required].sort()).toEqual(["codec", "diagrams"]);
    expect([...diagramSchema.required].sort()).toEqual(["envelope", "frame", "ranks"]);
    expect([...diagramSchema.properties.ranks.items.required].sort()).toEqual([...RANK_FIELDS].sort());
    expect([...CODEC_REQUEST_SCHEMA.properties.state.required].sort()).toEqual([...STATE_FIELDS].sort());
  });

  it("declares every rule the validator applies in the schema's own rule lists", () => {
    expect([...diagramSchema.properties.ranks["x-engram-rules"]]).toEqual([...RANKS_RULES]);
    expect([...diagramSchema.properties.ranks.items["x-engram-rules"]]).toEqual([...RANK_RULES]);
    const declared: string[] = [...RANK_RULES, ...RANKS_RULES];
    const fixtures = requestFixtures().filter((fixture) => fixture.rankRule || fixture.ranksRule);
    expect(fixtures.map((fixture) => fixture.rankRule ?? fixture.ranksRule).sort()).toEqual([...declared].sort());
  });

  it("accepts exactly what the schema accepts, fixture by fixture", () => {
    for (const fixture of requestFixtures()) {
      const structural = schemaAccepts(CODEC_REQUEST_SCHEMA as unknown as SchemaNode, fixture.value);
      const validator = validateCodecRequest(fixture.value).status === "ok";
      expect(validator, fixture.name).toBe(fixture.verdict === "ok");
      if (fixture.rankRule || fixture.ranksRule) {
        expect(structural, `${fixture.name}: a declared rule the schema cannot state`).toBe(true);
      } else {
        expect(structural, `${fixture.name}: schema and validator agree`).toBe(validator);
      }
    }
  });

  it("accepts a valid request and returns it unchanged", () => {
    const request = validRequest();
    const result = validateCodecRequest(request);
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.request).toBe(request);
  });

  it("accepts a structurally valid prior state without opening its seal", () => {
    const state = validState();
    const request = { ...validRequest(), state };
    const result = validateCodecRequest(request);
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.request.state).toBe(state);
    // The digest is form only here: opening the seal is E2's `state`.
    expect(validateCodecRequest({ ...validRequest(), state: { ...validState(), payload: "other" } }))
      .toMatchObject({ status: "ok" });
  });

  it("refuses a malformed prior state by field", () => {
    const cases: Array<[unknown, string, string]> = [
      [null, "codec-input-invalid", "state"],
      [[], "codec-input-invalid", "state"],
      [{ codec: "c", version: "1", payload: "{}" }, "codec-input-missing", "state.digest"],
      [{ ...validState(), digest: "A".repeat(64) }, "codec-input-invalid", "state.digest"],
      [{ ...validState(), run: "r" }, "codec-input-invalid", "state.run"],
    ];
    for (const [state, code, path] of cases) {
      const result = refusalOf(validateCodecRequest({ ...validRequest(), state }));
      expect(result.diagnostics[0]!.code).toBe(code);
      expect(result.diagnostics[0]!.path).toBe(path);
    }
  });

  it("refuses an unknown field at every level", () => {
    const atRequest = { ...validRequest(), strictness: true };
    expect(codesOf(validateCodecRequest(atRequest))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(validateCodecRequest(atRequest))).toBe("strictness");

    const atDiagram = validRequest();
    delete diagramOf(atDiagram).shapes;
    (diagramOf(atDiagram) as unknown as Record<string, unknown>).composition = {};
    expect(refusedPath(validateCodecRequest(atDiagram))).toBe("diagrams.section-a.composition");

    const atRank = validRequest();
    diagramOf(atRank).ranks = [{ recordRef: "ent-1", live: [0, 2], highWater: 2, retired: true }];
    expect(refusedPath(validateCodecRequest(atRank))).toBe("diagrams.section-a.ranks[0].retired");
  });

  it("refuses a field carried with an undefined value, as the schema reads it", () => {
    for (const field of ["strict", "state"] as const) {
      const request = { ...validRequest(), [field]: undefined };
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.path).toBe(field);
      expect(result.diagnostics[0]!.code).toBe("codec-input-invalid");
      expect(schemaAccepts(CODEC_REQUEST_SCHEMA as unknown as SchemaNode, request), field).toBe(false);
    }
  });

  it("refuses a missing required input by name", () => {
    expect(codesOf(validateCodecRequest({ codec: "carrier-json" }))).toEqual(["codec-input-missing"]);
    expect(codesOf(validateCodecRequest({ codec: "carrier-json", diagrams: {} }))).toEqual(["codec-input-missing"]);
    for (const field of ["envelope", "frame", "ranks"] as const) {
      const request = validRequest();
      delete diagramOf(request)[field];
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.code).toBe("codec-input-missing");
      expect(result.diagnostics[0]!.path).toBe(`diagrams.section-a.${field}`);
    }
  });

  it("refuses an incoherent rank set under the declared rules", () => {
    const invalidRanks: unknown[] = [
      [{ recordRef: "ent-1", live: [0, 1], highWater: 0 }],
      [{ recordRef: "ent-1", live: [0, 1], highWater: 1 }, { recordRef: "ent-1", live: [2], highWater: 2 }],
      [{ recordRef: "ent-2", live: [0, 1], highWater: 1 }, { recordRef: "ent-1", live: [0, 1], highWater: 1 }],
      [{ recordRef: "", live: [0, 1], highWater: 1 }],
      [{ recordRef: "ent-1", live: [-1, 0], highWater: 0 }],
      [{ recordRef: "ent-1", live: [1, 0], highWater: 1 }],
      [{ recordRef: "ent-1", live: [0, 0], highWater: 0 }],
      [{ recordRef: "ent-1", live: [0, 1.5], highWater: 2 }],
      [{ recordRef: "ent-1", live: [], highWater: -2 }],
      [{ recordRef: "ent-1", live: [], highWater: 0.5 }],
      [{ recordRef: "ent-1" }],
      ["ent-1"],
    ];
    for (const ranks of invalidRanks) {
      const request = validRequest();
      diagramOf(request).ranks = ranks;
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.code).toBe("codec-input-invalid");
      expect(result.diagnostics[0]!.path).toMatch(/^diagrams\.section-a\.ranks/);
    }
  });

  it("omits the default rank entry (live [0], highWater 0)", () => {
    const request = validRequest();
    diagramOf(request).ranks = [{ recordRef: "ent-1", live: [0], highWater: 0 }];
    expect(codesOf(validateCodecRequest(request))).toEqual(["codec-input-invalid"]);
  });

  it("reports the same diagnostics twice (pure validator)", () => {
    const first = validateCodecRequest({ codec: 42, diagrams: {}, extra: 1 });
    const second = validateCodecRequest({ codec: 42, diagrams: {}, extra: 1 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(refusalOf(first).diagnostics.length).toBeGreaterThan(1);
  });
});

describe("codec-port-contract: plan-check", () => {
  it("accepts a plan whose ready operation depends on a deferred one", () => {
    const reading = deferred({ opId: planId("d") });
    const writing = operation({ opId: planId("e"), dependsOn: [reading.opId] });
    expect(checkPlan({ operations: [writing], deferred: [reading] })).toEqual({ status: "ok" });
  });

  it("refuses an opId twice in one plan", () => {
    const twice = planId("f");
    const result = checkPlan({ operations: [operation({ opId: twice })], deferred: [deferred({ opId: twice })] });
    expect(codesOf(result)).toEqual(["codec-plan-invalid"]);
    expect(refusedPath(result)).toMatch(/deferred\[0\]\.opId/);
  });

  it("refuses an unknown dependency and a planted cycle", () => {
    const unknown = checkPlan({ operations: [operation({ dependsOn: [planId("z")] })], deferred: [] });
    expect(codesOf(unknown)).toEqual(["codec-plan-invalid"]);
    expect(refusedPath(unknown)).toMatch(/operations\[0\]\.dependsOn/);

    const first = operation({ opId: planId("g") });
    const second = operation({ opId: planId("h"), dependsOn: [first.opId] });
    const cyclic = { ...first, dependsOn: [second.opId] };
    const cycle = checkPlan({ operations: [cyclic, second], deferred: [] });
    expect(codesOf(cycle)).toEqual(["codec-plan-invalid"]);

    const self = checkPlan({
      operations: [operation({ opId: planId("i"), dependsOn: [planId("i")] })],
      deferred: [],
    });
    expect(codesOf(self)).toEqual(["codec-plan-invalid"]);
  });

  it("names the cycle members only, never their dependants", () => {
    const first = operation({ opId: planId("g") });
    const second = operation({ opId: planId("h") });
    const cycling = [{ ...first, dependsOn: [second.opId] }, { ...second, dependsOn: [first.opId] }];
    const downstream = operation({ opId: planId("k"), dependsOn: [second.opId] });
    const result = checkPlan({ operations: [...cycling, downstream], deferred: [] });
    const message = refusalOf(result).diagnostics.find((diagnostic) => diagnostic.message.startsWith("dependency cycle"));
    expect(message).toBeDefined();
    expect(message!.message).toBe(`dependency cycle: ${planId("g")}, ${planId("h")}`);
  });

  it("refuses an operation whose method contradicts its effect", () => {
    const rows: Array<[CodecOperation["effect"], string]> = [
      ["create", "GET"],
      ["read", "POST"],
      ["update", "PUT"],
      ["delete", "PATCH"],
    ];
    for (const [effect, method] of rows) {
      const result = checkPlan({ operations: [operation({ effect, method: method as never })], deferred: [] });
      expect(codesOf(result)).toEqual(["codec-plan-invalid"]);
    }
    expect(EFFECT_METHOD).toEqual({ read: "GET", create: "POST", update: "PATCH", delete: "DELETE" });
    expect([...EFFECTS]).toEqual(["read", "create", "update", "delete"]);
    expect([...HTTP_METHODS]).toEqual(["GET", "POST", "PATCH", "DELETE"]);
  });

  it("refuses an effect or a method outside its closed vocabulary", () => {
    const rows: Array<[Partial<CodecOperation>, string]> = [
      [{ effect: "publish" as never }, "operations[0].effect"],
      [{ method: "PUT" as never }, "operations[0].method"],
      [{ method: undefined as never }, "operations[0].method"],
      [{ effect: "publish" as never, method: undefined as never }, "operations[0].method"],
    ];
    for (const [overrides, path] of rows) {
      const result = refusalOf(checkPlan({ operations: [operation(overrides)], deferred: [] }));
      expect(codesOf(result).every((code) => code === "codec-plan-invalid")).toBe(true);
      expect(result.diagnostics.map((diagnostic) => diagnostic.path)).toContain(path);
    }
    const deferredEffect = checkPlan({ operations: [], deferred: [deferred({ effect: "publish" as never })] });
    expect(codesOf(deferredEffect)).toEqual(["codec-plan-invalid"]);
    expect(refusedPath(deferredEffect)).toBe("deferred[0].effect");
  });

  it("refuses a malformed opId or idempotencyKey", () => {
    const badIds = [`op1${"a".repeat(25)}`, `op1${"a".repeat(27)}`, `op1${"A".repeat(26)}`, `op2${"a".repeat(26)}`, ""];
    for (const opId of badIds) {
      expect(codesOf(checkPlan({ operations: [operation({ opId })], deferred: [] }))).toEqual(["codec-plan-invalid"]);
    }
    const badKeys = ["", "ik1", `ik1${"b".repeat(25)}`, `ik1${"1".repeat(26)}`, `bk1${"b".repeat(26)}`];
    for (const idempotencyKey of badKeys) {
      expect(codesOf(checkPlan({ operations: [operation({ idempotencyKey })], deferred: [] })))
        .toEqual(["codec-plan-invalid"]);
    }
  });

  it("reports every violation in a stable order", () => {
    const twice = planId("j");
    const result = checkPlan({
      operations: [operation({ opId: twice, effect: "delete", method: "POST" })],
      deferred: [deferred({ opId: twice })],
    });
    const paths = refusalOf(result).diagnostics.map((diagnostic) => diagnostic.path ?? "");
    expect(paths.length).toBeGreaterThan(1);
    expect([...paths].sort(compareCodePoints)).toEqual(paths);
  });
});

describe("codec-port-contract: closed result shapes", () => {
  const planned = operation({ opId: planId("k"), effect: "create", method: "POST" });
  const input = { operations: [planned], deferred: [] };
  const base = { opId: planned.opId, idempotencyKey: planned.idempotencyKey };
  const done: OpResult = { ...base, outcome: "done", status: 201, response: { id: "widget-1" } };
  const failed: OpResult = { ...base, outcome: "failed", status: 404 };
  const unknownOutcome: OpResult = { ...base, outcome: "unknown" };
  const resolved: OpResult = { ...base, outcome: "resolved", decision: "read-again", after: 0 };

  it("accepts each outcome with exactly its permitted fields", () => {
    for (const result of [done, failed, unknownOutcome, resolved]) {
      expect(checkResults(input, [result]), result.outcome).toEqual({ status: "ok" });
    }
    expect([...RESULT_FIELDS.done]).toEqual(["idempotencyKey", "opId", "outcome", "response", "status"]);
    expect([...RESULT_FIELDS.failed]).toEqual(["idempotencyKey", "opId", "outcome", "status"]);
    expect([...RESULT_FIELDS.unknown]).toEqual(["idempotencyKey", "opId", "outcome"]);
    expect([...RESULT_FIELDS.resolved]).toEqual(["after", "decision", "idempotencyKey", "opId", "outcome"]);
  });

  it("refuses a field its outcome does not permit", () => {
    const cases: Array<[OpResult, string]> = [
      [{ ...done, retry: 1 } as unknown as OpResult, "results[0].retry"],
      [{ ...unknownOutcome, status: 200 } as unknown as OpResult, "results[0].status"],
      [{ ...unknownOutcome, response: {} } as unknown as OpResult, "results[0].response"],
      [{ ...failed, response: {} } as unknown as OpResult, "results[0].response"],
      [{ ...resolved, status: 200 } as unknown as OpResult, "results[0].status"],
      [{ ...resolved, decision: "absent" } as unknown as OpResult, "results[0].decision"],
    ];
    for (const [result, path] of cases) {
      const refusal = refusalOf(checkResults(input, [result]));
      expect(codesOf(refusal)).toContain("codec-input-invalid");
      expect(refusal.diagnostics.map((diagnostic) => diagnostic.path)).toContain(path);
    }
  });

  it("refuses a result that is not an object, without throwing", () => {
    for (const value of [null, "done", [], 42]) {
      const run = (): unknown => checkResults(input, [value as unknown as OpResult]);
      expect(run, String(value)).not.toThrow();
      const refusal = refusalOf(run());
      expect(codesOf(refusal)).toEqual(["codec-input-invalid"]);
      expect(refusal.diagnostics[0]!.path).toBe("results[0]");
    }
  });

  it("refuses an opId twice in one delivery", () => {
    const result = checkResults(input, [done, { ...done }]);
    expect(codesOf(result)).toEqual(["codec-result-conflict"]);
    expect(codecKindOf("codec-result-conflict")).toBe("blocked");
  });

  it("refuses a result for an operation the plan never held", () => {
    const foreign = { ...done, opId: planId("z") };
    expect(codesOf(checkResults(input, [foreign]))).toEqual(["codec-result-unknown-op"]);
  });

  it("refuses a result for a deferred operation, which accepts none", () => {
    const reading = deferred({ opId: planId("m") });
    const result = checkResults({ operations: [], deferred: [reading] }, [{ ...base, opId: reading.opId, outcome: "unknown" }]);
    expect(codesOf(result)).toEqual(["codec-result-conflict"]);
  });

  it("refuses a key that is not the one issued for its opId", () => {
    const foreignKey = { ...done, idempotencyKey: `ik1${"d".repeat(26)}` };
    const result = checkResults(input, [foreignKey]);
    expect(codesOf(result)).toEqual(["codec-result-foreign"]);
    expect(codecKindOf("codec-result-foreign")).toBe("refused");
  });

  it("refuses the removed `absent` decision and a resolved without its page", () => {
    const absent = { ...base, outcome: "resolved", decision: "absent", after: 0 } as unknown as OpResult;
    expect(codesOf(checkResults(input, [absent]))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(checkResults(input, [absent]))).toBe("results[0].decision");

    const withoutPage = { ...base, outcome: "resolved", decision: "read-again" } as unknown as OpResult;
    expect(codesOf(checkResults(input, [withoutPage]))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(checkResults(input, [withoutPage]))).toBe("results[0].after");
  });

  it("refuses a malformed outcome, status or response", () => {
    const cases: OpResult[] = [
      { ...done, outcome: "failed", status: 42 } as OpResult,
      { ...base, outcome: "done", status: 200 } as OpResult,
      { ...base, idempotencyKey: "", outcome: "unknown" } as OpResult,
      { ...done, outcome: "landed" } as unknown as OpResult,
      { ...base, outcome: "failed", status: 200 } as OpResult,
    ];
    for (const result of cases) {
      const codes = codesOf(checkResults(input, [result]));
      expect(codes.length).toBeGreaterThan(0);
      expect(codes.every((code) => code === "codec-input-invalid")).toBe(true);
    }
  });

  it("validates a replayed delivery to the same verdict", () => {
    const first = checkResults(input, [done]);
    const second = checkResults(input, [{ ...done }]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe("codec-port-contract: a pull that never ends", () => {
  it("accepts pages issued in order from the first", () => {
    expect(checkPullPages([])).toEqual({ status: "ok" });
    expect(checkPullPages([1])).toEqual({ status: "ok" });
    expect(checkPullPages([1, 2, 3])).toEqual({ status: "ok" });
  });

  it("refuses a gap, a repeat and a page before 1", () => {
    for (const pages of [[2], [1, 3], [1, 1], [0]]) {
      const result = checkPullPages(pages);
      expect(codesOf(result)).toEqual(["codec-pull-loop"]);
      expect(codecKindOf("codec-pull-loop")).toBe("blocked");
    }
  });

  it("passes at the bound and refuses one page over", () => {
    expect(PULL_PAGE_BOUND).toBe(500);
    const atBound = Array.from({ length: PULL_PAGE_BOUND }, (_unused, index) => index + 1);
    expect(checkPullPages(atBound)).toEqual({ status: "ok" });
    expect(codesOf(checkPullPages([...atBound, PULL_PAGE_BOUND + 1]))).toEqual(["codec-pull-loop"]);
  });

  it("takes no bound argument a caller could raise", () => {
    expect(checkPullPages.length).toBe(1);
  });
});

describe("codec-port-contract: published entry surface", () => {
  it("exposes the E1 functions and closed tables from the entry module", () => {
    const published: Record<string, unknown> = {
      CHANGE_LIST_FORMAT,
      CODEC_CONTRACTS,
      CODEC_DIAGNOSTICS,
      CODEC_DIAGNOSTIC_KINDS,
      CODEC_IDS,
      CODEC_PORT_CONTRACT,
      CODEC_REQUEST_FORMAT,
      CODEC_REQUEST_SCHEMA,
      DESCRIPTOR_FIELDS,
      DIAGRAM_FIELDS,
      EFFECTS,
      EFFECT_METHOD,
      HTTP_METHODS,
      PULL_PAGE_BOUND,
      RANK_FIELDS,
      RANK_RULES,
      RANKS_RULES,
      REQUEST_FIELDS,
      STATE_FIELDS,
      checkPlan,
      checkPullPages,
      checkResults,
      codecKindOf,
      compareCodePoints,
      createCodecRegistry,
      listCodecs,
      registerCodec,
      resolveCodec,
      validateCodecRequest,
    };
    for (const [name, value] of Object.entries(published)) {
      expect(value, name).toBeDefined();
    }
    expect(published.checkPlan).toBeTypeOf("function");
    expect(published.createCodecRegistry).toBeTypeOf("function");
    expect(Object.isFrozen(published.EFFECT_METHOD)).toBe(true);
  });

  it("sorts strings by Unicode code point, not UTF-16 unit", () => {
    expect(compareCodePoints("\uFFFD", "\u{1F600}")).toBeLessThan(0);
    expect(compareCodePoints("\u{1F600}", "\uFFFD")).toBeGreaterThan(0);
    expect(compareCodePoints("aaa", "aab")).toBeLessThan(0);
    expect(compareCodePoints("same", "same")).toBe(0);
  });
});

// The published contract is closed data: every exported rule or field table is
// frozen at every level, so a caller cannot retarget a check at run time. One
// test per table, then the schema, then a sweep that leaves no exported table
// out of the inventory.
interface FrozenTable {
  readonly name: string;
  readonly table: object;
  /** The nested tables a table holds; each of them must be frozen too. */
  readonly nested?: readonly object[];
}

const PUBLISHED_TABLES: FrozenTable[] = [
  { name: "CODEC_CONTRACTS", table: CODEC_CONTRACTS },
  { name: "CODEC_IDS", table: CODEC_IDS },
  { name: "CODEC_DIAGNOSTIC_KINDS", table: CODEC_DIAGNOSTIC_KINDS },
  { name: "CODEC_DIAGNOSTICS", table: CODEC_DIAGNOSTICS, nested: CODEC_DIAGNOSTICS },
  { name: "CODEC_DIRECTIONS", table: CODEC_DIRECTIONS },
  { name: "PIVOT_CLASSES", table: PIVOT_CLASSES },
  { name: "GRAPHICAL_CLASSES", table: GRAPHICAL_CLASSES },
  { name: "CREATE_CAPABILITIES", table: CREATE_CAPABILITIES },
  { name: "EFFECTS", table: EFFECTS },
  { name: "HTTP_METHODS", table: HTTP_METHODS },
  { name: "EFFECT_METHOD", table: EFFECT_METHOD },
  { name: "OUTCOMES", table: OUTCOMES },
  { name: "RESOLUTIONS", table: RESOLUTIONS },
  { name: "RESULT_FIELDS", table: RESULT_FIELDS, nested: Object.values(RESULT_FIELDS) },
  { name: "DESCRIPTOR_FIELDS", table: DESCRIPTOR_FIELDS },
  { name: "REQUEST_FIELDS", table: REQUEST_FIELDS },
  { name: "DIAGRAM_FIELDS", table: DIAGRAM_FIELDS },
  { name: "RANK_FIELDS", table: RANK_FIELDS },
  { name: "STATE_FIELDS", table: STATE_FIELDS },
  { name: "REQUEST_REQUIRED", table: REQUEST_REQUIRED },
  { name: "DIAGRAM_REQUIRED", table: DIAGRAM_REQUIRED },
  { name: "RANK_RULES", table: RANK_RULES },
  { name: "RANKS_RULES", table: RANKS_RULES },
];

/** Writes into a published table: strict mode turns the attempt into a TypeError. */
function mutateTable(table: object): void {
  if (Array.isArray(table)) (table as unknown[]).push("planted");
  else (table as Record<string, unknown>).planted = true;
}

function collectObjects(value: unknown, found: object[]): void {
  if (typeof value !== "object" || value === null) return;
  found.push(value);
  for (const nested of Object.values(value)) collectObjects(nested, found);
}

describe("codec-port-contract: the published tables are closed data", () => {
  it.each(PUBLISHED_TABLES)("freezes $name and every table it holds", (row) => {
    expect(Object.isFrozen(row.table), row.name).toBe(true);
    expect(() => mutateTable(row.table), row.name).toThrow(TypeError);
    for (const nested of row.nested ?? []) {
      expect(Object.isFrozen(nested), `${row.name} holds a mutable table`).toBe(true);
      expect(() => mutateTable(nested), `${row.name} holds a writable table`).toThrow(TypeError);
    }
  });

  it("freezes the published schema at every level", () => {
    const nodes: object[] = [];
    collectObjects(CODEC_REQUEST_SCHEMA, nodes);
    expect(nodes.length).toBeGreaterThan(20);
    for (const node of nodes) expect(Object.isFrozen(node)).toBe(true);
    expect(() => {
      (CODEC_REQUEST_SCHEMA as unknown as { $id: string }).$id = "engram.codec-request/9.9";
    }).toThrow(TypeError);
    expect(() => {
      (CODEC_REQUEST_SCHEMA.properties as unknown as Record<string, unknown>).planted = {};
    }).toThrow(TypeError);
    expect(() => {
      const rules = CODEC_REQUEST_SCHEMA.properties.diagrams.additionalProperties.properties.ranks["x-engram-rules"];
      (rules as unknown as string[]).push("ascending");
    }).toThrow(TypeError);
  });

  it("leaves no exported array or object writable", () => {
    const exported = Object.entries(publishedEntry)
      // A pattern's only writable own property is `lastIndex`, which no
      // non-global match reads; every other exported object is contract data.
      .filter(([, value]) => typeof value === "object" && value !== null && !(value instanceof RegExp));
    expect(exported.length).toBeGreaterThanOrEqual(PUBLISHED_TABLES.length);
    expect(exported.filter(([, value]) => !Object.isFrozen(value)).map(([name]) => name)).toEqual([]);
  });
});
