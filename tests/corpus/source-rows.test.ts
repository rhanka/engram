import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { ENTITIES, FRAGMENTS, MAPPINGS, MENTIONS, TINY_FRAGMENT, typedSourceBytes } from "../fixtures/corpus/typed-fragments.js";
import { fieldNames, loadRows, reorderPlan, stagedKit, tableOf, typedPlan } from "../fixtures/corpus/typed-kit.js";

// P09 (GC:163, GC:179, GC:348): the five source/entity projectors over frozen fragments.
const sha256 = (data: Buffer | string) => `sha256:${createHash("sha256").update(data).digest("hex")}`;
const ENGRAM_A = "engram:typed/engram/a.ts", ENGRAM_B = "engram:typed/engram/b.ts", GRAPHLM = "graphlm:typed/graphlm/g.ts", BIG = "graphlm:typed/graphlm/big.ts";
const bytesOf = (ref: string) => { const at = ref.indexOf(":"); return typedSourceBytes(ref.slice(0, at), ref.slice(at + 1)); };
const ALL = ["sources", "renditions", "entities", "entity_mappings", "mentions"] as const;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const [MAPPING_A, MAPPING_R, MAPPING_U] = [MAPPINGS[0]!.mapping_id, MAPPINGS[1]!.mapping_id, MAPPINGS[2]!.mapping_id];
const TYPED_FRAGMENTS = [...FRAGMENTS.ast, ...FRAGMENTS.semantic];
type Row = Record<string, unknown>;
/** The fixture producer path with one mapping replaced, to prove the kind check. */
async function typedMappings(mappings: readonly Record<string, unknown>[]) {
  return (await loadRows()).sourceRowTables(typedPlan(), TYPED_FRAGMENTS, { mappings: mappings as never }).all();
}
/** One projection over the typed plan, the typed fragments and the producer rows the case replaces. */
const project = async (plan: unknown = typedPlan(), fragments: readonly unknown[] = TYPED_FRAGMENTS, rows: Row = {}) =>
  (await loadRows()).sourceRowTables(plan as never, fragments as never, rows as never).all();
const GRAPHLM_G = "graphlm:typed/graphlm/g.ts";
/** One otherwise-valid declaration per refusal code of the projector: the code, its case and the projection it refuses. */
const REFUSALS: [string, string, () => Promise<unknown>][] = [
  ["corpus-rows-invalid", "a frozen source with no byte", () => project(typedPlan({ sources: [{ ...typedPlan().sources[0]!, bytes: Buffer.alloc(0) }, ...typedPlan().sources.slice(1)] }))],
  ["corpus-rows-invalid", "a uri that leads with no git commit", () => project(typedPlan({ inputs: [{ ...typedPlan().inputs[0]!, uri: "typed/engram/a.ts" }, ...typedPlan().inputs.slice(1)] }))],
  ["corpus-rows-invalid", "a conversion whose sha256 is not a digest", () => project(typedPlan({ conversions: { [ENGRAM_A]: { tool: "pdf-text/v1", sha256: "converted" } } }))],
  ["corpus-rows-invalid", "a fragment with no ID", () => project(typedPlan(), [{ ...TYPED_FRAGMENTS[0]!, fragment_id: "" }])],
  ["corpus-rows-invalid", "a fragment whose digest is malformed", () => project(typedPlan(), [{ ...TYPED_FRAGMENTS[0]!, fragment_digest: "sha256:ab" }])],
  ["corpus-rows-invalid", "a covered range whose start is past its end", () => project(typedPlan(), [{ ...TYPED_FRAGMENTS[0]!, covered_ranges: [{ sourceRef: ENGRAM_A, startUtf8: 4, endUtf8: 2 }] }])],
  ["corpus-rows-invalid", "a mention with an empty candidate set", () => project(typedPlan(), TYPED_FRAGMENTS, { mentions: [{ ...MENTIONS[0]!, candidates: [] }] })],
  ["corpus-rows-extent", "a frozen extent shorter than the admitted bytes", () => project(typedPlan({ sources: [{ ...typedPlan().sources[0]!, end: 1 }, ...typedPlan().sources.slice(1)] }))],
  ["corpus-rows-duplicate", "one source admitted twice", () => project(typedPlan({ sources: [...typedPlan().sources, typedPlan().sources[0]!] }))],
  ["corpus-rows-duplicate", "one mapping_id declared twice", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: [MAPPINGS[0]!, { ...MAPPINGS[0]! }] })],
  ["corpus-rows-orphan", "one admitted input more than the source views", () => project(typedPlan({ inputs: [...typedPlan().inputs, { ...typedPlan().inputs[0]!, source_ref: "engram:typed/engram/c.ts" }] }))],
  ["corpus-rows-missing-source", "an input whose source view is absent", () => project(typedPlan({ sources: [{ ...typedPlan().sources[0]!, source_ref: "engram:typed/engram/c.ts" }, ...typedPlan().sources.slice(1)] }))],
  ["corpus-rows-missing-source", "an entity of a scope the plan does not admit", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: [...ENTITIES, { scope_ref: "ghost", entity_id: "x", display_name: "x" }] })],
  ["corpus-rows-mapping-target", "an alias with no canonical_id to resolve", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: [{ ...MAPPINGS[0]!, canonical_id: null }] })],
  ["corpus-rows-mapping-target", "a canonical_id outside the mapping scope", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: [{ ...MAPPINGS[0]!, canonical_id: "ghost" }] })],
  ["corpus-rows-mention-status", "a status outside resolved, ambiguous and unresolved", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mentions: [{ ...MENTIONS[0]!, status: "weird" }] })],
  ["corpus-rows-mention-status", "a resolved mention with two candidates", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mentions: [{ ...MENTIONS[0]!, candidates: ["dispatch", "Blue"] }] })],
  ["corpus-rows-missing-fragment", "a mapping that names an unadmitted fragment", () => project(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: [{ ...MAPPINGS[0]!, fragment_id: "typed-unknown" }] })],
  ["corpus-rows-scope", "a fragment that covers two scopes", () => project(typedPlan(), [{ ...TYPED_FRAGMENTS[0]!, covered_ranges: [{ sourceRef: ENGRAM_A, startUtf8: 0, endUtf8: 1 }, { sourceRef: GRAPHLM_G, startUtf8: 0, endUtf8: 1 }] }])],
];

const EXPECTED = join(import.meta.dirname, "..", "fixtures", "corpus", "expected-path.json");
let kit = { kitDir: "", drop: () => {} };
beforeAll(() => { kit = stagedKit(); });
afterAll(() => kit.drop());

describe("P09 sources, renditions and scoped entities", () => {
  it("sources, renditions and scoped entities are projected from frozen fragments; a rendition refers to its source and its ID hashes exactly [source_ref, text_sha256, conversion]", async () => {
    const rows = (await loadRows()).sourceRowTables(typedPlan()).all();
    expect(rows.sources.map((r) => r["source_ref"])).toEqual([ENGRAM_A, ENGRAM_B, BIG, GRAPHLM]);
    for (const row of rows.sources) {
      const ref = row["source_ref"] as string;
      expect(row["raw_sha256"]).toBe(sha256(bytesOf(ref)));
      expect(row["uri"]).toBe(`git:typed-commit:${ref.slice(ref.indexOf(":") + 1)}`);
      expect(row).toMatchObject({ source_version: "typed-commit", tree: "typed-tree", permitted_use: "conformance", family_id: "typed-family", split: "train", cutoff_ref: "2026-01-02T00:00:00+00:00" });
      expect(Object.keys(row)).toEqual(fieldNames(kit.kitDir, "sources"));
    }
    expect(rows.renditions.map((r) => r["source_ref"]).sort()).toEqual(rows.sources.map((r) => r["source_ref"]).sort());
    const ids = rows.renditions.map((r) => canonicalBytes([r["rendition_id"]]));
    expect(ids).toEqual([...ids].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    for (const row of rows.renditions) {
      const ref = row["source_ref"] as string;
      expect(row["rendition_id"]).toBe(sha256("engram-corpus/rendition/v1" + String.fromCharCode(0) + canonicalBytes([ref, row["text_sha256"], row["conversion"]])));
      expect(row["text_sha256"]).toBe(sha256(bytesOf(ref)));
      expect(row["byte_length"]).toBe(String(bytesOf(ref).length));
      expect(row["bytes"]).toBe(bytesOf(ref).toString("base64url"));
      expect(row["conversion"]).toBeNull();
      expect(Object.keys(row)).toEqual(fieldNames(kit.kitDir, "renditions"));
    }
  });

  it("a declared conversion is carried in the rendition ID, and neither the media digest nor a fourth member enters it", async () => {
    const conversion = canonicalBytes({ tool: "pdf-text/v1" });
    const rows = (await loadRows()).sourceRowTables(typedPlan({ conversions: { [ENGRAM_A]: { tool: "pdf-text/v1", sha256: sha256("converted") } } })).all();
    const row = rows.renditions.find((r) => r["source_ref"] === ENGRAM_A)!;
    expect(row).toMatchObject({ text_sha256: sha256("converted"), conversion });
    expect(row["rendition_id"]).toBe(sha256("engram-corpus/rendition/v1" + String.fromCharCode(0) + canonicalBytes([ENGRAM_A, sha256("converted"), { tool: "pdf-text/v1" }])));
    const media = rows.sources.find((s) => s["source_ref"] === ENGRAM_A)!;
    expect(row["rendition_id"]).not.toBe(sha256("engram-corpus/rendition/v1" + String.fromCharCode(0) + canonicalBytes([ENGRAM_A, sha256("converted"), { tool: "pdf-text/v1" }, media["raw_sha256"]])));
    expect(rows.renditions.find((r) => r["source_ref"] === ENGRAM_B)).toMatchObject({ conversion: null, text_sha256: sha256(bytesOf(ENGRAM_B)) });
  });

  it("a frozen source whose bytes do not hash to the committed raw_sha256 is refused, and no table is returned", async () => {
    const plan = typedPlan();
    const at = plan.inputs.findIndex((input) => input.source_ref === ENGRAM_A);
    plan.inputs[at] = { ...plan.inputs[at]!, raw_sha256: sha256("other bytes") };
    await expect(async () => (await loadRows()).sourceRowTables(plan).all()).rejects.toMatchObject({ code: "corpus-rows-digest-mismatch" });
  });

  it("every table is sorted by the UTF-8 bytes of its canonical primary-key array, whatever the admission order", async () => {
    const forward = (await loadRows()).sourceRowTables(typedPlan()).all();
    expect((await loadRows()).sourceRowTables(reorderPlan(typedPlan())).all()).toEqual(forward);
    for (const name of ALL) {
      const primary = tableOf(kit.kitDir, name).primaryKey;
      const canonical = forward[name].map((row) => canonicalBytes(primary.map((key) => row[key] ?? null)));
      expect(canonical).toEqual([...canonical].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))));
    }
  });

  it("the three mappings are projected with their kinds: an alias whose canonical entity sorts into the other shard, a redirect, and an unlinked mapping with a null canonical_id", async () => {
    const rows = (await loadRows()).sourceRowTables(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: MAPPINGS }).all();
    const kinds = rows.entity_mappings.map((r) => r["kind"]);
    expect(kinds).toEqual(["alias", "redirect", "unlinked"]);
    const byId = new Map(rows.entity_mappings.map((r) => [r["mapping_id"], r]));
    expect(byId.get(MAPPING_A)).toMatchObject({ scope_ref: "engram", canonical_id: "graphlm-dispatch", mapping_version: "typed-v1" });
    expect(byId.get(MAPPING_R))!.toMatchObject({ scope_ref: "engram", canonical_id: "graphlm-dispatch" });
    expect(byId.get(MAPPING_U)!.canonical_id ?? null).toBeNull();
    for (const row of rows.entity_mappings) {
      expect(Object.keys(row)).toEqual(fieldNames(kit.kitDir, "entity_mappings"));
      expect(typeof row["fragment_id"]).toBe("string");
    }
    const last = (scope: string) => canonicalBytes([scope, "dispatch"]) < canonicalBytes([scope, "graphlm-dispatch"]);
    expect(last("engram")).toBe(true);
    expect(rows.entities.map((r) => [r["scope_ref"], r["entity_id"]])).toContainEqual(["engram", "graphlm-dispatch"]);
    expect(rows.entities.map((r) => [r["scope_ref"], r["entity_id"]])).toContainEqual(["engram", "dispatch"]);
    expect(rows.entities.map((r) => [r["scope_ref"], r["entity_id"]])).toEqual(ENTITIES.map((e) => [e.scope_ref, e.entity_id]).sort((a, b) => Buffer.compare(Buffer.from(canonicalBytes(a)), Buffer.from(canonicalBytes(b)))));
  });

  it("ambiguity is never a mapping kind: an ambiguous mapping is refused, and only the mention keeps its candidate set", async () => {
    await expect(async () => typedMappings([{ ...MAPPINGS[0]!, kind: "ambiguous" }])).rejects.toMatchObject({ code: "corpus-rows-mapping-kind" });
    const rows = (await loadRows()).sourceRowTables(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: MAPPINGS, mentions: MENTIONS }).all();
    expect(rows.entity_mappings.map((r) => r["kind"])).not.toContain("ambiguous");
    expect(rows.mentions.map((r) => r["status"])).toContain("ambiguous");
  });

  it("both mentions are projected and join their evidence and their fragment: one resolved, one that keeps its ambiguous candidate set; ambiguity is never a mapping kind", async () => {
    const rows = (await loadRows()).sourceRowTables(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: MAPPINGS, mentions: MENTIONS }).all();
    const byId = new Map(rows.mentions.map((r) => [r["mention_id"], r]));
    const resolved = byId.get(MENTIONS[0].mention_id)!, ambiguous = byId.get(MENTIONS[1].mention_id)!;
    expect(resolved).toMatchObject({ scope_ref: "engram", status: "resolved", candidate_ids: ["dispatch"], evidence_id: MENTIONS[0].evidence_id });
    expect(ambiguous).toMatchObject({ scope_ref: "graphlm", status: "ambiguous", evidence_id: MENTIONS[1].evidence_id });
    expect(ambiguous["candidate_ids"]).toEqual(["Blue", "graphlm-dispatch"]);
    for (const row of rows.mentions) {
      expect(Object.keys(row)).toEqual(fieldNames(kit.kitDir, "mentions"));
      expect(TYPED_FRAGMENTS.map((f) => f.fragment_id)).toContain(row["fragment_id"]);
    }
  });

  it("an unresolved mapping is kept as data with its mapping version, and every declared candidate joins an entity of the mention scope", async () => {
    const rows = (await loadRows()).sourceRowTables(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: MAPPINGS, mentions: MENTIONS }).all();
    const unlinked = rows.entity_mappings.find((r) => r["mapping_id"] === MAPPING_U)!;
    expect(unlinked).toMatchObject({ kind: "unlinked", canonical_id: null, mapping_version: "typed-v1" });
    for (const mention of rows.mentions) {
      for (const candidate of mention["candidate_ids"] as string[]) {
        expect(rows.entities).toContainEqual({ scope_ref: mention["scope_ref"], entity_id: candidate, display_name: candidate });
      }
    }
    const stray = MENTIONS.map((m) => m.mention_id === MENTIONS[0].mention_id ? { ...m, candidates: ["elsewhere-only"] } : m);
    await expect(async () => (await loadRows()).sourceRowTables(typedPlan(), TYPED_FRAGMENTS, { entities: ENTITIES, mappings: MAPPINGS, mentions: stray }).all())
      .rejects.toMatchObject({ code: "corpus-rows-mention-candidate" });
  });

  it("on the tiny fixture the entities rows carry the three entity IDs of expected-path.json in its scope", async () => {
    const path = JSON.parse(readFileSync(EXPECTED, "utf8")) as { scope: string; entities: Record<string, string> };
    const ids = Object.values(path.entities).sort();
    const entities = ids.map((entity_id) => ({ scope_ref: path.scope, entity_id, display_name: entity_id.split("_").pop() as string }));
    const tinyBytes = readFileSync(join(import.meta.dirname, "..", "fixtures", "corpus", "tiny", "src", "entry.ts"));
    const plan = { ...typedPlan(), sources: [{ ...typedPlan().sources[0]!, source_ref: `${path.scope}:src/entry.ts`, bytes: tinyBytes, end: tinyBytes.length }],
      inputs: [{ ...typedPlan().inputs[0]!, source_ref: `${path.scope}:src/entry.ts`, raw_sha256: sha256(tinyBytes) }] };
    const rows = (await loadRows()).sourceRowTables(plan, [TINY_FRAGMENT], { entities }).all();
    expect(rows.entities.map((r) => r["entity_id"])).toEqual(ids);
    for (const row of rows.entities) expect(row["scope_ref"]).toBe(path.scope);
  });

  it("every refusal code of the projector is pinned by one otherwise-valid declaration", async () => {
    const codes = new Set<string>();
    for (const [code, why, run] of REFUSALS) {
      const error = await run().then(() => null, (e: { code?: string }) => e);
      expect(code, why).toBe(error?.code);
      codes.add(code);
    }
    expect([...codes].sort()).toEqual(["corpus-rows-duplicate", "corpus-rows-extent", "corpus-rows-invalid", "corpus-rows-mapping-target",
      "corpus-rows-mention-status", "corpus-rows-missing-fragment", "corpus-rows-missing-source", "corpus-rows-orphan", "corpus-rows-scope"]);
  });

  it("source_version is the commit OID its uri names, never the tree OID, and permitted_use is required: a plan that omits it is refused", async () => {
    const rows = (await loadRows()).sourceRowTables(typedPlan()).all();
    for (const row of rows.sources) {
      const uri = row["uri"] as string, commit = uri.slice("git:".length, uri.lastIndexOf(":"));
      expect([row["source_version"], row["tree"], commit]).toEqual([commit, "typed-tree", "typed-commit"]);
    }
    expect(rows.sources.every((row) => row["source_version"] !== row["tree"])).toBe(true);
    const { permitted_use, ...bare } = typedPlan();
    void permitted_use;
    await expect(async () => (await loadRows()).sourceRowTables(bare as never).all()).rejects.toMatchObject({ code: "corpus-rows-invalid" });
  });

  it("a raw_sha256 of the admitted bytes shaped as anything but sha256:<64 hex> is refused as ill-formed, not as a digest mismatch", async () => {
    const plan = typedPlan(), at = plan.inputs.findIndex((input) => input.source_ref === ENGRAM_A);
    plan.inputs[at] = { ...plan.inputs[at]!, raw_sha256: `sha256:${"A".repeat(64)}` };
    await expect(async () => (await loadRows()).sourceRowTables(plan).all()).rejects.toMatchObject({ code: "corpus-rows-invalid" });
  });
});
