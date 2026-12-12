import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vitest";
import { Footer } from "apache-arrow/fb/footer";
import { ByteBuffer } from "flatbuffers";
import { bindArrowProfile, type ArrowFieldDescriptor, type BoundArrowProfile } from "../../src/corpus/arrow.js";
import { readKitAsset, stageKitTree } from "../../src/corpus/contract-assets.js";
import { assertionPreimage, digestFor, evidencePreimage, factPreimage, slotKeyFor } from "../../src/corpus/identity.js";
import { checkReleaseEnvelope, sealRelease, type SealedRelease } from "../../src/corpus/manifest.js";
import type { Row } from "../../src/corpus/membership-rows.js";
import { writeCorpusShards, type CorpusShard } from "../../src/corpus/shards.js";
import { FlatBuffer } from "../../src/corpus/verify-flatbuffer.js";
import { VerifyFilesError, verifyCorpusFiles } from "../../src/corpus/verify-files.js";
import { verifyCorpusRows } from "../../src/corpus/verify-rows.js";
import { decodeCorpusTables } from "../../src/corpus/verify-row-tables.js";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { readCorpusShard, replayL04 } from "./l04-replay.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const sha = (bytes: string | Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const logicalDigests = {
  A: "sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051",
  B: "sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8",
};
const profiles = ["graphlm-local-fixture", "@sentropic/engram"] as const;
type Producer = typeof profiles[number];
type Tables = Record<string, Row[]>;
type Mutation = (tables: Tables, directory: string, files: CorpusShard[], envelope: SealedRelease) => void;
type Vector = readonly [name: string, mutate: Mutation, diagnostic: RegExp];

let root: string;
let profile: BoundArrowProfile;
let fixture: ReturnType<typeof replayL04>;
let acceptsSchema: (doc: unknown) => boolean;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "p16-"));
  const kit = join(root, "kit");
  mkdirSync(kit);
  stageKitTree({ repoRoot: REPO, kitDir: kit });
  profile = await bindArrowProfile(kit);
  const { default: Ajv2020 } = await import("ajv/dist/2020.js");
  const schema = JSON.parse(readKitAsset(kit, "schemas/engram-corpus-release-v1.json").toString("utf8"));
  acceptsSchema = new Ajv2020({ strict: true }).compile(schema);
  fixture = replayL04(profile, root, "A");
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function row(tables: Tables, table: string, key: string, value: unknown): Row {
  return tables[table]!.find((item) => item[key] === value)!;
}

function rekeyAssertions(tables: Tables): void {
  for (const assertion of tables.assertions!) {
    const fragment = row(tables, "fragments", "fragment_id", assertion.fragment_id);
    const preimage = assertionPreimage(
      assertion.fact_key as string, assertion.source_ref as string, assertion.evidence_version as string,
      fragment.producer as string, fragment.derivation_version as string, assertion.occurrence as string,
    );
    const id = digestFor("engram-corpus/assertion/v1", preimage);
    for (const citation of tables.assertion_evidence!.filter((item) => item.assertion_id === assertion.assertion_id)) {
      citation.assertion_id = id;
    }
    assertion.assertion_id = id;
  }
}

function rekeyEvidence(tables: Tables, evidence: Row, id: string): void {
  for (const table of ["assertion_evidence", "mentions", "hyperedge_members"]) {
    for (const reference of tables[table]!.filter((item) => item.evidence_id === evidence.evidence_id)) {
      reference.evidence_id = id;
    }
  }
  for (const assertion of tables.assertions!.filter((item) => item.evidence_version === evidence.evidence_id)) {
    assertion.evidence_version = id;
  }
  evidence.evidence_id = id;
  rekeyAssertions(tables);
}

function makeRelease(producer: Producer, mutate: Mutation) {
  const directory = mkdtempSync(join(root, "case-"));
  const replay = fixture;
  const tables = structuredClone(replay.tables);
  if (producer === "@sentropic/engram") {
    for (const fragment of tables.fragments!) {
      fragment.producer = producer;
      fragment.review_basis = "unreviewed";
    }
    for (const assertion of tables.assertions!) {
      assertion.review_status = "unreviewed";
    }
    rekeyAssertions(tables);
  }
  const files = writeCorpusShards(profile, directory, tables);
  const envelope = sealRelease({
    ...structuredClone(replay.envelope), profile, tables, files, parent: null, producer,
    producer_versions: { ...replay.envelope.producer_versions, producer },
    policies: { ...replay.envelope.policies, byte_view: producer === profiles[0] ? "synthetic-fixture" : "committed-source" },
  });
  mutate(tables, directory, files, envelope);
  expect(acceptsSchema(envelope)).toBe(true);
  return { directory, envelope, tables };
}

function reseal(envelope: SealedRelease, changes: Record<string, unknown> = {}): void {
  Object.assign(envelope.body, changes);
  envelope.release_id = digestFor("engram-corpus/release/v1", envelope.body);
}

function withRows(change: (tables: Tables) => void): Mutation {
  return (tables, directory, files, envelope) => {
    change(tables);
    const updated = writeCorpusShards(profile, directory, tables);
    const inputs = tables.sources!.map(({ source_ref, uri, tree, blob, raw_sha256, dedup_clusters }) => ({
      source_ref, uri, tree, blob, raw_sha256, dedup_clusters,
    }));
    const source_plan = { ...envelope.source_plan, inputs };
    Object.assign(envelope, sealRelease({
      profile, tables, ...envelope, source_plan, files: updated, parent: null,
      ontology: envelope.body.ontology as { single_valued: string[] },
      cursor_by_authority: envelope.body.cursor_by_authority as { authority: string; cursor: string }[],
    }));
  };
}

function shardValue(field: ArrowFieldDescriptor, value: unknown): unknown {
  if (value === null) {
    return null;
  }
  switch (field.type) {
    case "FixedSizeBinary[32]": return Buffer.from((value as string).slice(7), "hex");
    case "Binary": return Buffer.from(value as string, "base64url");
    case "UInt64":
    case "Int64": return BigInt(value as string);
    default: return field.logicalType === "rfc8785" ? canonicalBytes(value) : value;
  }
}

function replaceShard(
  directory: string, files: CorpusShard[], role: string, shard: number, mutate: (rows: Row[]) => void,
  wireValue = shardValue,
): void {
  const file = files.find((entry) => entry.role === role && entry.shard === shard)!;
  const path = join(directory, file.path);
  const table = profile.byName.get(role)!;
  const rows = readCorpusShard(profile, table, readFileSync(path));
  mutate(rows);
  const { arrow } = profile;
  const writer = new arrow.RecordBatchFileWriter();
  writer.reset(undefined, table.schema);
  // An empty shard carries no batch, as in writeCorpusShards: a 0-row batch omits its length slot.
  if (rows.length > 0) {
    const children = table.fields.map((field, index) => arrow.vectorFromArray(
      rows.map((item) => wireValue(field, item[field.name])), table.schema.fields[index]!.type,
    ).data[0]!);
    const data = arrow.makeData({ type: new arrow.Struct(table.schema.fields), children, length: rows.length });
    writer.write(new arrow.RecordBatch(table.schema, data));
  }
  const bytes = writer.finish().toUint8Array(true);
  writeFileSync(path, bytes);
  Object.assign(file, { bytes: String(bytes.length), rows: String(rows.length), sha256: sha(bytes) });
}

function coverageDuplicate(tables: Tables, directory: string, files: CorpusShard[], envelope: SealedRelease): void {
  const coverage = tables.coverage![0]!;
  replaceShard(directory, files, "coverage", 1, (rows) => {
    rows[0] = coverage;
  });
  tables.coverage![1] = { ...coverage };
  commitPhysicalChanges(tables, envelope);
}

function commitPhysicalChanges(tables: Tables, envelope: SealedRelease): void {
  const ordered = Object.fromEntries(profile.tables.map((table) => [
    table.name,
    [...tables[table.name]!].sort((a, b) => Buffer.compare(
      Buffer.from(canonicalBytes(table.primaryKey.map((key) => a[key]))),
      Buffer.from(canonicalBytes(table.primaryKey.map((key) => b[key]))),
    )),
  ]));
  reseal(envelope, {
    file_catalog: sha(canonicalBytes(envelope.files)),
    logical_state_digest: digestFor("engram-corpus/logical-state/v1", ordered),
  });
}

function evidenceRange(start: string, end: string): Mutation {
  return withRows((tables) => {
    const evidence = row(tables, "evidence", "start", "88");
    const rendition = row(tables, "renditions", "rendition_id", evidence.rendition_id);
    evidence.start = start;
    evidence.end = end;
    evidence.slice_sha256 = sha(Buffer.from(rendition.bytes as string, "base64url").subarray(Number(start), Number(end)));
    rekeyEvidence(tables, evidence, digestFor("engram-corpus/evidence/v1", evidencePreimage(
      evidence.source_ref as string, evidence.source_sha256 as string, evidence.text_sha256 as string,
      rendition.conversion, start, end, evidence.role as string,
    )));
  });
}

function coveragePair(status: string, reason: string | null): Mutation {
  return withRows((tables) => {
    const coverage = tables.coverage![0]!;
    coverage.status = status;
    coverage.exclusion_reason = reason;
  });
}

function mentionMutation(change: (mention: Row, tables: Tables) => void, status: string): Mutation {
  return withRows((tables) => {
    change(tables.mentions!.find((mention) => mention.status === status)!, tables);
  });
}

const scopeForeign = (table: string): Mutation => withRows((tables) => {
  tables[table]![0]!.scope_ref = "foreign";
});

const rules: { name: string; vectors: Vector[] }[] = [
  {
    name: "L06-1: two fragments with different producer labels: the dissenting fragment is rejected, even when both modes are supported",
    vectors: [["producer", withRows((tables) => {
      const fragment = tables.fragments![0]!;
      fragment.producer = profiles.find((producer) => producer !== fragment.producer);
      rekeyAssertions(tables);
    }), /fragment producer/]],
  },
  {
    name: "L06-2: fragments.input_sha256 set to the hash of a proper subrange: the fragment lineage is rejected",
    vectors: [["fragment input", withRows((tables) => {
      const fragment = tables.fragments![0]!;
      const rendition = row(tables, "renditions", "source_ref", fragment.source_ref);
      fragment.input_sha256 = sha(Buffer.from(rendition.bytes as string, "base64url").subarray(0, 1));
    }), /fragment input/]],
  },
  {
    name: "L06-3: the only coverage row of a fragment removed, then a coverage row duplicated in place of another's: both inventories are rejected",
    vectors: [
      ["missing coverage", withRows((tables) => {
        tables.coverage!.pop();
      }), /coverage inventory/],
      ["duplicate coverage", coverageDuplicate, /coverage.*duplicate primary key/],
      ["coverage status vocabulary", coveragePair("foreign", "withdrawn"), /coverage/],
      ["coverage reason vocabulary", coveragePair("excluded", "foreign"), /coverage/],
      ["included with exclusion reason", coveragePair("included", "withdrawn"), /coverage/],
      ["excluded without exclusion reason", coveragePair("excluded", null), /coverage/],
      ["plan-exclusion provenance", coveragePair("excluded", "plan-exclusion"), /coverage exclusion provenance/],
      ["coverage source lineage", withRows((tables) => {
        tables.coverage![0]!.source_ref = tables.coverage!.find((row) => row.source_ref !== tables.coverage![0]!.source_ref)!.source_ref;
      }), /coverage lineage/],
    ],
  },
  {
    name: "L06-4: ambiguous injected as a mapping kind is rejected; the ambiguity stays in the mention status and its candidate IDs",
    vectors: [["mapping kind", withRows((tables) => {
      tables.entity_mappings![0]!.kind = "ambiguous";
    }), /mapping kind/],
    ["alias mapping target", withRows((tables) => {
      tables.entity_mappings!.find((row) => row.kind === "alias")!.canonical_id = null;
    }), /canonical mapping entity/],
    ["redirect mapping target", withRows((tables) => {
      tables.entity_mappings!.find((row) => row.kind === "redirect")!.canonical_id = "missing";
    }), /canonical mapping entity/],
    ["mention status vocabulary", mentionMutation((mention) => {
      mention.status = "foreign";
    }, "ambiguous"), /mention status:/],
    ["resolved mention candidates", mentionMutation((mention, tables) => {
      mention.candidate_ids = tables.entities!.slice(0, 2).map((entity) => entity.entity_id);
    }, "resolved"), /mention resolved candidates/],
    ["ambiguous mention candidates", mentionMutation((mention) => {
      mention.candidate_ids = [mention.candidate_ids[0]];
    }, "ambiguous"), /mention ambiguous candidates/],
    ["duplicate mention candidates", mentionMutation((mention) => {
      mention.candidate_ids = [mention.candidate_ids[0], mention.candidate_ids[0]];
    }, "ambiguous"), /mention candidate list/],
    ["empty mention candidates", mentionMutation((mention) => {
      mention.candidate_ids = [];
    }, "resolved"), /mention candidate list/],
    ["unsorted mention candidates", mentionMutation((mention) => {
      mention.candidate_ids = [...(mention.candidate_ids as string[])].reverse();
    }, "ambiguous"), /mention candidate list/]],
  },
  {
    name: "L06-5: one scoped row moved to another scope is rejected",
    vectors: [["row scope", withRows((tables) => {
      tables.mentions![0]!.scope_ref = "foreign";
    }), /mentions.*scope/],
    ["entity scope", scopeForeign("entities"), /entities scope/],
    ["mapping scope", scopeForeign("entity_mappings"), /entity_mappings scope/],
    ["assertion scope", scopeForeign("assertions"), /assertions scope/],
    ["hyperedge scope", scopeForeign("hyperedges"), /hyperedges scope/],
    ["coverage scope", scopeForeign("coverage"), /coverage scope/]],
  },
  {
    name: "L06-6: an empty range, then a cut inside a multibyte character: both are rejected before resolution",
    vectors: [
      ["empty range", evidenceRange("88", "88"), /corpus-span-empty/],
      ["UTF-8 boundary", evidenceRange("89", "95"), /corpus-span-utf8-boundary/],
      ["reversed range", evidenceRange("95", "88"), /corpus-span-range/],
      ["out-of-bounds range", evidenceRange("88", "99999"), /corpus-span-range/],
    ],
  },
  {
    name: "L06-7: an evidence ID minted with JSON numbers for the two offsets is rejected while the physical UInt64 values stay valid",
    vectors: [["evidence ID", withRows((tables) => {
      const evidence = row(tables, "evidence", "start", "88");
      const rendition = row(tables, "renditions", "rendition_id", evidence.rendition_id);
      const preimage = [evidence.source_ref, evidence.source_sha256, evidence.text_sha256, rendition.conversion, 88, 95, evidence.role];
      rekeyEvidence(tables, evidence, digestFor("engram-corpus/evidence/v1", preimage));
    }), /evidence ID/]],
  },
  {
    name: "L06-8: a rendition ID hashed over a fourth member, the original media digest, is rejected",
    vectors: [["rendition ID", withRows((tables) => {
      const rendition = tables.renditions![0]!;
      const source = row(tables, "sources", "source_ref", rendition.source_ref);
      const preimage = [rendition.source_ref, rendition.text_sha256, rendition.conversion, source.raw_sha256];
      const id = digestFor("engram-corpus/rendition/v1", preimage);
      for (const evidence of tables.evidence!.filter((item) => item.rendition_id === rendition.rendition_id)) {
        evidence.rendition_id = id;
      }
      rendition.rendition_id = id;
    }), /rendition ID/]],
  },
];

const projections: Vector[] = [
  ["logical digest", (_, __, ___, envelope) => reseal(envelope, { logical_state_digest: sha("wrong") }), /corpus-release-logical/],
  ["release ID", (_, __, ___, envelope) => {
    envelope.release_id = sha("wrong");
  }, /corpus-release-logical/],
  ["plan scope", (_, __, ___, envelope) => {
    envelope.source_plan.scope_ref = "foreign";
    reseal(envelope, { source_plan: sha(canonicalBytes(envelope.source_plan)) });
  }, /corpus-release-plan/],
  ["body purpose", (_, __, ___, envelope) => {
    envelope.body.purpose_ref = "foreign";
    envelope.release_id = digestFor("engram-corpus/release/v1", envelope.body);
  }, /corpus-release-plan/],
  ["policy purpose", (_, __, ___, envelope) => {
    envelope.policies.purpose_ref = "foreign";
    reseal(envelope, { policies: sha(canonicalBytes(envelope.policies)) });
  }, /corpus-release-plan/],
  ["source_versions", (_, __, ___, envelope) => {
    envelope.source_versions.reverse();
    reseal(envelope, { source_versions_manifest: sha(canonicalBytes(envelope.source_versions)) });
  }, /corpus-release-projection/],
  ["source_plan.inputs", (_, __, ___, envelope) => {
    (envelope.source_plan.inputs as unknown[]).reverse();
    reseal(envelope, { source_plan: sha(canonicalBytes(envelope.source_plan)) });
  }, /corpus-release-projection/],
  ["split_manifest", (_, __, ___, envelope) => {
    (envelope.split_manifest.members as unknown[]).reverse();
    reseal(envelope, { split_manifest: sha(canonicalBytes(envelope.split_manifest)) });
  }, /corpus-release-projection/],
  ["sort order", (tables, directory, files, envelope) => {
    const [first, second] = tables.entities!;
    replaceShard(directory, files, "entities", 0, (rows) => {
      rows[0] = second!;
    });
    replaceShard(directory, files, "entities", 1, (rows) => {
      rows[0] = first!;
    });
    commitPhysicalChanges(tables, envelope);
  }, /entities.*sort order/],
];

const corruptions: Vector[] = [
  ["orphan", withRows((tables) => {
    tables.hyperedge_members![0]!.member_id = "missing";
  }), /member entity/],
  ["duplicate key", (tables, directory, files, envelope) => {
    const first = tables.entities![0]!;
    replaceShard(directory, files, "entities", 1, (rows) => {
      rows[0] = first;
    });
    tables.entities![1] = { ...first };
    commitPhysicalChanges(tables, envelope);
  }, /entities.*duplicate primary key/],
  ["changed literal", withRows((tables) => {
    row(tables, "assertions", "object_kind", "literal").literal_bytes = "YQ";
  }), /fact key/],
];

function refuse(producer: Producer, [name, mutate, diagnostic]: Vector): void {
  const { directory, envelope } = makeRelease(producer, mutate);
  verifyCorpusFiles(profile, directory, envelope.files);
  expect(() => verifyCorpusRows(profile, directory, envelope), `${producer} / ${name}`).toThrow(diagnostic);
}

for (const { name, vectors } of rules) {
  it(name, () => {
    for (const producer of profiles) {
      for (const vector of vectors) {
        refuse(producer, vector);
      }
    }
  });
}

it("IDs, sort order, logical state and joins are recomputed from the decoded rows, and "
  + "source_versions, source_plan.inputs and split_manifest equal their row projections exactly", () => {
  for (const vector of [...projections, ...corruptions]) {
    refuse(profiles[0], vector);
  }
});

it("each mutation keeps every other row valid and recomputes the enclosing hashes, so that no physical failure masks the target", () => {
  for (const { vectors } of rules) {
    for (const [name, mutate, diagnostic] of vectors) {
      const { directory, envelope, tables } = makeRelease(profiles[0], mutate);
      verifyCorpusFiles(profile, directory, envelope.files);
      checkReleaseEnvelope(envelope, tables, profile);
      expect(() => verifyCorpusRows(profile, directory, envelope), name).toThrow(diagnostic);
    }
  }
});

it("an orphan row, a duplicate primary key and a changed literal are rejected even with resealed physical hashes", () => {
  for (const vector of corruptions) {
    refuse(profiles[0], vector);
  }
});

it("the eight cases run on decoded rows of both producer profiles", () => {
  for (const producer of profiles) {
    const { directory, envelope } = makeRelease(producer, () => {});
    expect(verifyCorpusRows(profile, directory, envelope)).toBe(envelope.body.logical_state_digest);
    for (const { vectors } of rules) {
      for (const vector of vectors) {
        refuse(producer, vector);
      }
    }
  }
});

it("both sealed L04 replays pass with their expected logical digests", () => {
  let parent: string | null = null;
  for (const label of ["A", "B"] as const) {
    const { directory, tables, envelope } = replayL04(profile, root, label);
    const sealed = sealRelease({ ...envelope, profile, tables, parent });
    expect(acceptsSchema(sealed)).toBe(true);
    writeFileSync(join(directory, "manifest.json"), JSON.stringify(sealed));
    const result = verifyCorpusRows(profile, directory, JSON.parse(readFileSync(join(directory, "manifest.json"), "utf8")));
    expect(result).toBe(logicalDigests[label]);
    console.info(`L04 ${label} ${sealed.release_id} ${result}`);
    parent = sealed.release_id;
  }
});

function changeField(table: string, field: string, value: unknown, find: (row: Row) => boolean = () => true): Mutation {
  return withRows((tables) => {
    tables[table]!.find(find)![field] = value;
  });
}

const literal = (item: Row) => item.object_kind === "literal";
const entity = (item: Row) => item.object_kind === "entity";
const unanchored = (item: Row) => item.start === null;
const anchored = (item: Row) => item.start !== null;
const missingDigest = sha("missing");
const additional: Vector[] = [
  ["source split lineage", changeField("sources", "family_id", "foreign"), /source split lineage/],
  ["fragment source", changeField("fragments", "source_ref", "missing"), /fragment source/],
  ["rendition source", changeField("renditions", "source_ref", "missing"), /rendition source/],
  ["rendition length", changeField("renditions", "byte_length", "1"), /rendition length/],
  ["rendition text digest", changeField("renditions", "text_sha256", missingDigest), /rendition text digest/],
  ["raw rendition digest", withRows((tables) => {
    const rendition = tables.renditions![0]!;
    const source = row(tables, "sources", "source_ref", rendition.source_ref);
    source.raw_sha256 = missingDigest;
    row(tables, "fragments", "source_ref", rendition.source_ref).input_sha256 = missingDigest;
  }), /raw rendition digest/],
  ["rendition UTF-8", withRows((tables) => {
    const { source_ref } = tables.renditions![0]!;
    const bytes = Buffer.from([0xff]);
    const text_sha256 = sha(bytes);
    const conversion = { tool: "fixture-extra" };
    const rendition_id = digestFor("engram-corpus/rendition/v1", [source_ref, text_sha256, conversion]);
    tables.renditions!.push({ source_ref, text_sha256, conversion, rendition_id, byte_length: "1", bytes: bytes.toString("base64url") });
  }), /rendition UTF-8/],
  ["evidence source", changeField("evidence", "source_ref", "missing"), /evidence source/],
  ["evidence rendition", changeField("evidence", "rendition_id", missingDigest), /evidence rendition/],
  ["evidence lineage", changeField("evidence", "source_sha256", missingDigest), /evidence lineage/],
  ["unanchored evidence", changeField("evidence", "locator", null, unanchored), /unanchored evidence/],
  ["exact evidence end", changeField("evidence", "end", null, anchored), /exact evidence end/],
  ["evidence slice digest", changeField("evidence", "slice_sha256", missingDigest, anchored), /evidence slice digest/],
  ["assertion source", changeField("assertions", "source_ref", "missing"), /assertion source/],
  ["assertion fragment", changeField("assertions", "fragment_id", missingDigest), /assertion fragment/],
  ["assertion orientation", changeField("assertions", "direction", "reverse"), /assertion lineage or orientation/],
  ["assertion subject", changeField("assertions", "subject_id", "missing"), /assertion subject/],
  ["assertion object entity", changeField("assertions", "object_entity_id", "missing", entity), /assertion object entity/],
  ["entity object union", changeField("assertions", "literal_bytes", "YQ", entity), /entity object union/],
  ["literal object union", changeField("assertions", "object_entity_id", "Blue", literal), /literal object union/],
  ["slot key", changeField("assertions", "slot_key", missingDigest), /slot key/],
  ["citation assertion", changeField("assertion_evidence", "assertion_id", missingDigest), /citation assertion/],
  ["citation evidence", changeField("assertion_evidence", "evidence_id", missingDigest), /citation evidence/],
  ["citation order", changeField("assertion_evidence", "ordinal", 99), /citation order/],
  ["primary assertion evidence", withRows((tables) => {
    const assertion = tables.assertions!.find(literal)!;
    tables.assertion_evidence = tables.assertion_evidence!.filter((citation) => citation.assertion_id !== assertion.assertion_id);
  }), /primary assertion evidence/],
  ["assertion ID", changeField("assertions", "occurrence", "foreign"), /assertion ID/],
  ["revision membership", changeField("assertions", "source_version", "foreign"), /revision membership/],
  ["invalid time interval", withRows((tables) => {
    Object.assign(tables.assertions![0]!, { validity_kind: "interval_ms", source_version: null, valid_from_ms: "2", valid_to_ms: "1" });
  }), /invalid time interval/],
  ["invalid score basis", changeField("assertions", "calibration", "foreign"), /invalid score basis/],
  ["mapping fragment", changeField("entity_mappings", "fragment_id", missingDigest), /mapping fragment/],
  ["unlinked mapping target", changeField("entity_mappings", "canonical_id", "Blue", (item) => item.kind === "unlinked"), /unlinked mapping target/],
  ["canonical mapping entity", changeField("entity_mappings", "canonical_id", "missing", (item) => item.kind === "alias"), /canonical mapping entity/],
  ["mention evidence", changeField("mentions", "evidence_id", missingDigest), /mention evidence/],
  ["mention fragment", changeField("mentions", "fragment_id", missingDigest), /mention fragment/],
  ["mention lineage", withRows((tables) => {
    const mention = tables.mentions![0]!;
    const fragment = row(tables, "fragments", "fragment_id", mention.fragment_id);
    mention.evidence_id = tables.evidence!.find((item) => item.source_ref !== fragment.source_ref)!.evidence_id;
  }), /mention lineage/],
  ["mention candidate list", changeField("mentions", "candidate_ids", { invalid: true }), /mention candidate list/],
  ["mention candidate entity", changeField("mentions", "candidate_ids", ["missing"]), /mention candidate entity/],
  ["hyperedge fragment", changeField("hyperedges", "fragment_id", missingDigest), /hyperedge fragment/],
  ["member hyperedge", changeField("hyperedge_members", "hyperedge_id", "missing"), /member hyperedge/],
  ["member evidence", changeField("hyperedge_members", "evidence_id", missingDigest), /member evidence/],
  ["coverage fragment", changeField("coverage", "fragment_id", missingDigest), /coverage fragment/],
  ["coverage lineage", changeField("coverage", "split_component", "foreign"), /coverage lineage/],
  ["coverage assertion count", changeField("coverage", "assertion_count", 99), /coverage counts/],
  ["coverage unresolved count", changeField("coverage", "unresolved_count", 99), /coverage counts/],
  ["source permitted_use lineage", changeField("sources", "permitted_use", "foreign"), /source split lineage/],
  ["source split field lineage", changeField("sources", "split", "foreign"), /source split lineage/],
  ["source cutoff lineage", changeField("sources", "cutoff_ref", "foreign"), /source split lineage/],
  ["source exclusion lineage", changeField("sources", "exclusion_refs", ["foreign"]), /source split lineage/],
  ["source derived_from lineage", changeField("sources", "derived_from", {}), /source split lineage/],
  ["invalid score origin", changeField("assertions", "score_origin", "foreign"), /invalid score basis/],
  ["invalid origin_refs", changeField("assertions", "origin_refs", { invalid: true }), /assertion lineage or orientation/],
  ["invalid qualifiers type", changeField("assertions", "qualifiers", {}), /assertion lineage or orientation/],
  ["assertion fragment source mismatch", withRows((tables) => {
    const assertion = tables.assertions![0]!;
    assertion.fragment_id = tables.fragments!.find((fragment) => fragment.source_ref !== assertion.source_ref)!.fragment_id;
    rekeyAssertions(tables);
  }), /assertion lineage or orientation/],
  ["primary evidence identity", withRows((tables) => {
    const assertion = tables.assertions!.find(literal)!;
    assertion.evidence_version = tables.evidence!.find((item) =>
      item.source_ref === assertion.source_ref && item.evidence_id !== assertion.evidence_version)!.evidence_id;
    rekeyAssertions(tables);
  }), /primary assertion evidence/],
  ["primary evidence source", withRows((tables) => {
    const assertion = tables.assertions!.find(literal)!;
    const otherFragment = tables.fragments!.find((fragment) => fragment.source_ref !== assertion.source_ref)!;
    assertion.source_ref = otherFragment.source_ref;
    assertion.fragment_id = otherFragment.fragment_id;
    rekeyAssertions(tables);
  }), /primary assertion evidence/],
  ["object kind vocabulary", changeField("assertions", "object_kind", "foreign", literal), /literal object union/],
  ["literal bytes required", changeField("assertions", "literal_bytes", null, literal), /literal object union/],
  ["literal datatype required", changeField("assertions", "literal_datatype", null, literal), /literal object union/],
  ["entity object datatype union", changeField("assertions", "literal_datatype", "x", entity), /entity object union/],
  ["revision valid_from", changeField("assertions", "valid_from_ms", "1", (item) => item.validity_kind === "source_revision"), /revision membership/],
  ["interval valid_from required", withRows((tables) => {
    Object.assign(tables.assertions![0]!, { validity_kind: "interval_ms", source_version: null, valid_from_ms: null, valid_to_ms: "2" });
  }), /invalid time interval/],
  ["interval source_version forbidden", withRows((tables) => {
    Object.assign(tables.assertions![0]!, { validity_kind: "interval_ms", source_version: "foreign", valid_from_ms: "1", valid_to_ms: "2" });
  }), /invalid time interval/],
  ["validity kind vocabulary", withRows((tables) => {
    Object.assign(tables.assertions![0]!, { validity_kind: "foreign", source_version: null, valid_from_ms: "1", valid_to_ms: "2" });
  }), /invalid time interval/],
  ["unanchored slice", changeField("evidence", "slice_sha256", missingDigest, unanchored), /unanchored evidence/],
  ["unanchored end", changeField("evidence", "end", "1", unanchored), /unanchored evidence/],
  ["evidence text lineage", changeField("evidence", "text_sha256", missingDigest, anchored), /evidence lineage/],
  ["evidence rendition source lineage", withRows((tables) => {
    const evidence = tables.evidence!.find(anchored)!;
    const other = tables.sources!.find((source) => source.source_ref !== evidence.source_ref)!;
    const rendition = row(tables, "renditions", "rendition_id", evidence.rendition_id);
    evidence.source_ref = other.source_ref;
    evidence.source_sha256 = other.raw_sha256;
    rekeyEvidence(tables, evidence, digestFor("engram-corpus/evidence/v1", evidencePreimage(
      evidence.source_ref as string, evidence.source_sha256 as string, evidence.text_sha256 as string,
      rendition.conversion, evidence.start as string, evidence.end as string, evidence.role as string,
    )));
  }), /evidence lineage/],
  ["malformed qualifier shape", withRows((tables) => {
    const assertion = tables.assertions!.find(literal)!;
    const qualifiers = [["only-one"]];
    const object = ["literal", ["base64url", assertion.literal_bytes], assertion.literal_datatype, assertion.literal_unit, assertion.literal_language];
    assertion.qualifiers = qualifiers;
    assertion.fact_key = digestFor("engram-corpus/fact/v1", factPreimage(
      assertion.scope_ref as string, assertion.subject_id as string, assertion.predicate as string, object, qualifiers));
    assertion.slot_key = slotKeyFor(assertion.predicate as string, fixture.envelope.ontology.single_valued,
      assertion.scope_ref as string, assertion.subject_id as string, qualifiers);
    rekeyAssertions(tables);
  }), /assertion qualifiers/],
];

it.each(additional)("refuses %s with a valid physical seal", (name, mutate, diagnostic) => {
  refuse(profiles[0], [name, mutate, diagnostic]);
});

it("fragment review basis is closed and producer compatible in both profiles", () => {
  for (const producer of profiles) {
    refuse(producer, ["review basis vocabulary", changeField("fragments", "review_basis", "foreign"), /review basis/]);
    refuse(producer, ["deterministic review basis", withRows((tables) => {
      tables.fragments!.find((fragment) => fragment.grammar_digest === null)!.review_basis = "deterministic";
    }), /deterministic needs grammar/]);
    refuse(producer, ["llm-dual-judged review basis", withRows((tables) => {
      tables.fragments!.find((fragment) => fragment.prompt_digest === null)!.review_basis = "llm-dual-judged";
    }), /llm-dual-judged needs a prompt/]);
  }
  refuse(profiles[1], ["synthetic-fixture review basis", changeField("fragments", "review_basis", "synthetic-fixture"),
    /synthetic-fixture is a fixture-only/]);
  const { directory, envelope } = makeRelease(profiles[0], withRows((tables) => {
    tables.fragments!.find((fragment) => fragment.grammar_digest !== null && fragment.prompt_digest === null)!.review_basis = "deterministic";
  }));
  expect(verifyCorpusRows(profile, directory, envelope)).toBe(envelope.body.logical_state_digest);
});

it("refuses a wrong shard distribution with a valid physical seal", () => {
  const { directory, envelope } = makeRelease(profiles[0], (tables, directory, files, envelope) => {
    replaceShard(directory, files, "entities", 0, (rows) => {
      rows.pop();
    });
    replaceShard(directory, files, "entities", 1, (rows) => {
      rows.unshift(tables.entities![0]!);
    });
    commitPhysicalChanges(tables, envelope);
  });
  verifyCorpusFiles(profile, directory, envelope.files);
  expect(() => verifyCorpusRows(profile, directory, envelope)).toThrow(/entities shard distribution \[corpus-verify-logical\]/);
});

const wireVectors = [
  ["a null in a required field", "entities", "display_name", null, /display_name is null/],
  ["noncanonical JSON", "mentions", "candidate_ids", '["Blue", "dispatch"]', /candidate_ids is not canonical JSON/],
  ["a nonfinite score", "assertions", "raw_score", Infinity, /raw_score is not finite/],
  ["a null review_basis", "fragments", "review_basis", null, /review_basis is null/],
] as const;

it.each(wireVectors)("refuses %s in decoded Arrow data", (_, table, column, value, diagnostic) => {
  const { directory, envelope } = makeRelease(profiles[0], (_, directory, files, envelope) => {
    replaceShard(directory, files, table, 0, () => {}, (field, original) =>
      field.name === column ? value : shardValue(field, original));
    reseal(envelope, { file_catalog: sha(canonicalBytes(files)) });
  });
  expect(() => decodeCorpusTables(profile, directory, envelope.files)).toThrow(diagnostic);
});

it("refuses a shard replaced after physical verification", () => {
  const { directory, envelope, tables } = makeRelease(profiles[0], () => {});
  verifyCorpusFiles(profile, directory, envelope.files);
  tables.entities![0]!.display_name = "different";
  writeCorpusShards(profile, directory, tables);
  expect(() => decodeCorpusTables(profile, directory, envelope.files)).toThrow(/shard changed after physical verification/);
});

it("propagates a physical refusal before opening logical rows", () => {
  const { directory, envelope } = makeRelease(profiles[0], () => {});
  envelope.files[0]!.rows = "999";
  reseal(envelope, { file_catalog: sha(canonicalBytes(envelope.files)) });
  expect(() => verifyCorpusRows(profile, directory, envelope)).toThrow(/corpus-verify-rows/);
});

// The offsets vector of a variable-length field never decreases; swapping the two entries of one
// field declares a span that ends before it starts, while its extents and validity stay physically
// valid, so the offsets order is the only thing wrong with the file.
function invertDisplayNameOffsets(bytes: Buffer, path: string): void {
  const footerStart = bytes.length - 10 - bytes.readInt32LE(bytes.length - 10);
  const block = Footer.getRootAsFooter(new ByteBuffer(bytes.subarray(footerStart))).recordBatches(0)!;
  const blockOffset = Number(block.offset());
  const prefixLength = bytes.readInt32LE(blockOffset + 4);
  const bodyStart = blockOffset + 8 + prefixLength + ((8 - (prefixLength % 8)) % 8);
  const message = new FlatBuffer(bytes, path, blockOffset + 8, blockOffset + 8 + prefixLength).root("batch 0 message");
  const header = message.table(2, "batch 0 header")!;
  const nodes = header.vector(1, 16, "batch field nodes");
  const buffers = header.vector(2, 16, "batch buffers");
  const table = profile.byName.get("entities")!;
  const fieldIndex = table.fields.findIndex((field) => field.name === "display_name");
  const bufferIndex = table.fields.slice(0, fieldIndex).reduce((total, field) =>
    total + (field.type === "Utf8" || field.type === "Binary" ? 3 : 2), 0);
  const nodeAt = nodes.at + fieldIndex * 16;
  const offsetsAt = buffers.at + (bufferIndex + 1) * 16;
  const offsetsLength = bytes.readBigInt64LE(offsetsAt + 8);
  const offsetsStart = bodyStart + Number(bytes.readBigInt64LE(offsetsAt));
  if (bytes.readBigInt64LE(nodeAt) !== 1n || offsetsLength < 8n) {
    throw new Error("test helper: unexpected entities shard 0 layout");
  }
  const first = bytes.readInt32LE(offsetsStart);
  const second = bytes.readInt32LE(offsetsStart + 4);
  if (second <= first) {
    throw new Error("test helper: display_name offsets do not increase");
  }
  bytes.writeInt32LE(second, offsetsStart);
  bytes.writeInt32LE(first, offsetsStart + 4);
}

it("refuses invalid UTF-8 in a variable-length Arrow field", () => {
  const { directory, envelope } = makeRelease(profiles[0], (_, directory, files, envelope) => {
    const entry = files.find((file) => file.role === "entities" && file.shard === 0)!;
    const path = join(directory, entry.path);
    const bytes = readFileSync(path);
    const batch = [...profile.arrow.RecordBatchReader.from(bytes)][0]!;
    batch.getChild("display_name")!.data[0]!.values[0] = 0xff;
    writeFileSync(path, bytes);
    entry.sha256 = sha(bytes);
    reseal(envelope, { file_catalog: sha(canonicalBytes(files)) });
  });
  verifyCorpusFiles(profile, directory, envelope.files);
  expect(() => decodeCorpusTables(profile, directory, envelope.files)).toThrow("invalid UTF-8 for display_name");
});

it("refuses invalid offsets in a variable-length Arrow field", () => {
  const { directory, envelope } = makeRelease(profiles[0], (_, directory, files, envelope) => {
    const entry = files.find((file) => file.role === "entities" && file.shard === 0)!;
    const path = join(directory, entry.path);
    const bytes = readFileSync(path);
    invertDisplayNameOffsets(bytes, entry.path);
    writeFileSync(path, bytes);
    entry.sha256 = sha(bytes);
    reseal(envelope, { file_catalog: sha(canonicalBytes(files)) });
  });
  // Physical verification orders the offsets and runs first: the refusal is a VerifyFilesError with
  // the offsets code, so no row of the shard is decoded.
  let caught: unknown = null;
  try {
    verifyCorpusRows(profile, directory, envelope);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(VerifyFilesError);
  expect((caught as VerifyFilesError).code).toBe("corpus-verify-offsets");
  expect((caught as VerifyFilesError).message)
    .toContain("entities/shard-0.arrow: field display_name offset 1 is 0");
  // These very bytes are a logical defect too, so the physical phase is what stops the decode.
  expect(() => decodeCorpusTables(profile, directory, envelope.files))
    .toThrow("invalid offsets for display_name [corpus-verify-logical]");
});

it("preserves a leading BOM in a decoded string", () => {
  const change = changeField("entities", "display_name", "\uFEFFBlue");
  const { directory, envelope } = makeRelease(profiles[0], change);
  expect(verifyCorpusRows(profile, directory, envelope)).toBe(envelope.body.logical_state_digest);
});

it("refuses unsorted qualifier names even when hashed in that order", () => {
  const mutate = withRows((tables) => {
    const assertion = tables.assertions!.find(literal)!;
    const scope = assertion.scope_ref as string;
    const subject = assertion.subject_id as string;
    const predicate = assertion.predicate as string;
    const qualifiers = [["z", ["first", "second"]], ["a", ["third"]]];
    const object = ["literal", ["base64url", assertion.literal_bytes], assertion.literal_datatype, assertion.literal_unit, assertion.literal_language];
    assertion.qualifiers = qualifiers;
    assertion.fact_key = digestFor("engram-corpus/fact/v1", factPreimage(scope, subject, predicate, object, qualifiers));
    assertion.slot_key = slotKeyFor(predicate, fixture.envelope.ontology.single_valued, scope, subject, qualifiers);
    rekeyAssertions(tables);
  });
  refuse(profiles[0], ["qualifier order", mutate, /assertion qualifiers/]);
});
