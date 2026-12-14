// C08 paired handoff (plan/11 C08; GC:146, GC:386, GC:393, GC:395).
// Real A and B under C01's engram.corpus-backend pin and its P08 fragment route:
// B edits only src/route.ts, blue() -> green(). The entry hop keeps its assertion
// and evidence IDs; the default_backend slot persists with a new fact, assertion,
// evidence ID and callee slice. Scratch repositories live under the worktree .tmp/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { afterEach, describe, expect, it } from "vitest";
import { projectAssertionRows, type AssertionContext, type AssertionTables, type SupportInput } from "../../src/corpus/assertion-rows.js";
import { BACKEND_TEMPLATE_DIGEST, validateBackendTemplate } from "../../src/corpus/edits.js";
import { DERIVATION, PRODUCER } from "../../src/corpus/fragment-input.js";
import { digestFor } from "../../src/corpus/identity.js";
import {
  PAIR_DOMAIN, PairedHandoffError, runPairedHandoff, verifyPairedHandoff,
  type PairSide,
} from "../../src/corpus/paired-handoff.js";
import { groundBackend } from "../fixtures/corpus/backend-fragment.js";
import { addControlFile, buildPairRepo, sha256Hex, type TinyPair } from "../fixtures/corpus/tiny-repo.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const FIXTURE = join(REPO, "tests/fixtures/corpus");
const TEMPLATE_TEXT = readFileSync(join(FIXTURE, "backend-template-v1.json"), "utf8");
const PIN = validateBackendTemplate(TEMPLATE_TEXT);
const PAIR = JSON.parse(readFileSync(join(FIXTURE, "expected-pair.json"), "utf8")) as Record<string, any>;
const PATH = JSON.parse(readFileSync(join(FIXTURE, "expected-path.json"), "utf8")) as Record<string, any>;
const ENTRY_REF = "tiny:src/entry.ts";
const ROUTE_REF = "tiny:src/route.ts";
const ENTRY_BYTES = readFileSync(join(FIXTURE, "tiny/src/entry.ts"));
const CUTOFF = "2026-01-03T00:00:00Z";
const sha = (data: Buffer | string): string => `sha256:${sha256Hex(data)}`;
const DIGEST_A = sha("pair-release-a"), DIGEST_B = sha("pair-release-b");
const PLAN_A = sha("pair-plan-a"), PLAN_B = sha("pair-plan-b");
const PINS = {
  extractor: `sha256:${"1".repeat(64)}`, grammar: `sha256:${"2".repeat(64)}`, model: null, prompt: null,
  config: "sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
  profile: "sha256:72e55617a3c9eb673bac21422c25551672c38905ad2d934239d568c8c662fa4d",
};
const BINDINGS = { dispatch: "route_dispatch", blue: "route_blue", green: "route_green" };
type Row = Record<string, any>;

const scratch: string[] = [];
afterEach(() => { while (scratch.length > 0) rmSync(scratch.pop() as string, { recursive: true, force: true }); });
function workdir(): string {
  mkdirSync(join(REPO, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(REPO, ".tmp", "c08-pair-"));
  scratch.push(dir);
  return dir;
}
function refused(action: () => unknown, suffix: string): void {
  let failure: unknown;
  try { action(); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(PairedHandoffError);
  expect(failure).toMatchObject({ code: `corpus-paired-${suffix}` });
}
function gitEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[k];
  env.GIT_CONFIG_GLOBAL = "/dev/null"; env.GIT_CONFIG_SYSTEM = "/dev/null";
  return env;
}
const gitOut = (repo: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd: repo, encoding: "utf8", env: gitEnv() }).trim();

function callsSupports(callee: "blue" | "green", bytes: Buffer, version: string): SupportInput[] {
  const start = bytes.indexOf(`return ${callee}();`) + "return ".length;
  const hop0 = PATH.hops[0] as Row;
  return [{
    fragment_id: "tiny-entry-ast", source_ref: hop0.source_ref, occurrence: hop0.occurrence, predicate: "calls",
    subject_id: hop0.subject_id, object: { kind: "entity", id: hop0.object_entity_id },
    evidence: [{ source_ref: hop0.source_ref, role: hop0.role, start: Number(hop0.utf8[0]), end: Number(hop0.utf8[1]) }],
    basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
  }, {
    fragment_id: "tiny-route-ast", source_ref: ROUTE_REF, occurrence: `calls@${start}-${start + callee.length}`,
    predicate: "calls", subject_id: "route_dispatch", object: { kind: "entity", id: `route_${callee}` },
    evidence: [{ source_ref: ROUTE_REF, role: "callee", start, end: start + callee.length }],
    basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed",
  }];
}
function contextFor(routeBytes: Buffer, version: string, extra: Partial<AssertionContext> = {}): AssertionContext {
  const source = (source_ref: string, bytes: Buffer) => ({ source_ref, raw_sha256: sha(bytes), source_version: version, bytes });
  return {
    scope_ref: "tiny", single_valued: ["default_backend"],
    sources: [source(ENTRY_REF, ENTRY_BYTES), source(ROUTE_REF, routeBytes), ...(extra.sources ?? [])],
    fragments: [
      { fragment_id: "tiny-entry-ast", producer: PRODUCER, derivation_version: DERIVATION },
      { fragment_id: "tiny-route-ast", producer: PRODUCER, derivation_version: DERIVATION },
      { fragment_id: "tiny-backend", producer: PRODUCER, derivation_version: DERIVATION },
      ...(extra.fragments ?? []),
    ],
  };
}
function backendSupport(bytes: Buffer, sourceRef = ROUTE_REF, fragmentId = "tiny-backend") {
  const grounded = groundBackend({ sourceBytes: bytes, sourceRef, fragmentId, bindings: BINDINGS, template: TEMPLATE_TEXT, pins: PINS });
  if (grounded.status !== "grounded") throw new Error(`grounding failed: ${grounded.reason}`);
  return grounded;
}
function sideTables(pair: TinyPair, which: "a" | "b", extraSupports: SupportInput[] = [], extra: Partial<AssertionContext> = {}): AssertionTables {
  const bytes = which === "a" ? pair.routeABytes : pair.routeBBytes;
  const callee = which === "a" ? "blue" : "green";
  const version = (which === "a" ? pair.a : pair.b).commit;
  return projectAssertionRows(
    [...callsSupports(callee, bytes, version), backendSupport(bytes).support, ...extraSupports],
    contextFor(bytes, version, extra));
}
function group(split: "train" | "dev") {
  return { family_id: "tiny-family", split, cutoff_ref: CUTOFF, permitted_use: "conformance", exclusions: [] as string[] };
}
function sideA(pair: TinyPair, tables?: AssertionTables): PairSide {
  return {
    split: "train", group: group("train"), release_id: DIGEST_A, source_plan_digest: PLAN_A,
    template_pin: BACKEND_TEMPLATE_DIGEST, tables: (tables ?? sideTables(pair, "a")) as PairSide["tables"],
  };
}
function sideB(pair: TinyPair, tables?: AssertionTables): PairSide {
  return {
    split: "dev", group: group("dev"), release_id: DIGEST_B, source_plan_digest: PLAN_B,
    template_pin: BACKEND_TEMPLATE_DIGEST, tables: (tables ?? sideTables(pair, "b")) as PairSide["tables"],
  };
}
const ENTRY = { subject_id: "entry_entry", object_entity_id: "route_dispatch" };
const verify = (a: PairSide, b: PairSide, withdraw?: { side: "a" | "b"; assertion_id: string }) =>
  verifyPairedHandoff({ pin: PIN, entry: ENTRY, a, b, ...(withdraw ? { withdraw } : {}) });
const backendOf = (tables: AssertionTables) =>
  tables.assertions.filter((r) => r["predicate"] === "default_backend") as Row[];

describe("C08 real A/B pair", () => {
  it("B edits only src/route.ts from blue() to green(): entry blob, ranges and entry identity unchanged", () => {
    const pair = buildPairRepo(workdir());
    expect(pair.a.commit).toBe(PAIR.a.commit);
    expect(pair.a.tree).toBe(PAIR.a.tree);
    expect(pair.b.commit).not.toBe(pair.a.commit);
    expect(pair.b.tree).not.toBe(pair.a.tree);
    expect(gitOut(pair.a.dir, "diff", "--name-only", pair.a.commit, pair.b.commit)).toBe("src/route.ts");
    expect(pair.b.blobs["src/entry.ts"]).toBe(pair.a.blobs["src/entry.ts"]);
    expect(pair.b.blobs["src/entry.ts"]).toBe(PAIR.b.entry_blob);
    expect(pair.b.blobs["src/route.ts"]).toBe(PAIR.b.route_blob);
    expect(sha256Hex(pair.routeABytes)).toBe(PATH.sources[1].raw_sha256);
    expect(`sha256:${sha256Hex(pair.routeBBytes)}`).toBe(PAIR.b.route_raw_sha256);
    expect(pair.routeBBytes.toString("utf8")).toContain("return green();");
    expect(pair.routeBBytes.toString("utf8")).not.toContain("return blue();");
    // The unrelated third-file control leaves both memberships and identities unchanged.
    const controlled = addControlFile(pair.b);
    expect(controlled.commit).not.toBe(pair.b.commit);
    expect(controlled.blobs).toEqual(pair.b.blobs);
    const rebound = backendSupport(pair.routeBBytes);
    expect(rebound.sliceSha256).toBe(PAIR.b.backend.evidence_slice_sha256);
    expect(sideTables(pair, "b").assertions.find((r) => r["predicate"] === "default_backend"))
      .toMatchObject({ assertion_id: PAIR.b.backend.assertion_id, evidence_version: PAIR.b.backend.evidence_id });
  });

  it("the entry --calls--> dispatch assertion and evidence IDs stay identical while the default_backend slot persists with a new fact, assertion, evidence ID and callee slice", () => {
    const pair = buildPairRepo(workdir());
    const handoff = verify(sideA(pair), sideB(pair));
    expect(handoff.entry).toEqual({
      assertion_id: PAIR.entry_hop.assertion_id, evidence_id: PAIR.entry_hop.evidence_id,
      fact_key: PAIR.entry_hop.fact_key, evidence_slice_sha256: PAIR.entry_hop.evidence_slice_sha256,
    });
    expect(handoff.a).toMatchObject({
      release_id: DIGEST_A, source_plan_digest: PLAN_A, object_entity_id: "route_blue",
      fact_key: PAIR.a.backend.fact_key, slot_key: PAIR.a.backend.slot_key,
      assertion_ids: [PAIR.a.backend.assertion_id], evidence_ids: [PAIR.a.backend.evidence_id],
      slice_sha256s: [PAIR.a.backend.evidence_slice_sha256],
      calls_assertion_id: PAIR.a.second_hop_calls.assertion_id,
    });
    expect(handoff.b).toMatchObject({
      release_id: DIGEST_B, source_plan_digest: PLAN_B, object_entity_id: "route_green",
      fact_key: PAIR.b.backend.fact_key, slot_key: PAIR.b.backend.slot_key,
      assertion_ids: [PAIR.b.backend.assertion_id], evidence_ids: [PAIR.b.backend.evidence_id],
      slice_sha256s: [PAIR.b.backend.evidence_slice_sha256],
      calls_assertion_id: PAIR.b.second_hop_calls.assertion_id,
    });
    expect(handoff.b.slot_key).toBe(handoff.a.slot_key);
    expect(handoff.b.fact_key).not.toBe(handoff.a.fact_key);
    expect(handoff.b.assertion_ids).not.toEqual(handoff.a.assertion_ids);
    expect(handoff.b.evidence_ids).not.toEqual(handoff.a.evidence_ids);
    expect(handoff.b.slice_sha256s).not.toEqual(handoff.a.slice_sha256s);
    expect(PAIR.b.backend.evidence_slice_sha256).toBe(sha("green"));
    expect(PAIR.a.backend.evidence_slice_sha256).toBe(sha("blue"));
    // The handoff digest binds the closed summary body.
    const { digest, ...body } = handoff;
    expect(digest).toBe(digestFor(PAIR_DOMAIN, body));
    expect(createHash("sha256").update("x").digest("hex")).toHaveLength(64);
  });

  it("both paths check: A resolves entry -> dispatch -> blue and B resolves entry -> dispatch -> green end to end", () => {
    const pair = buildPairRepo(workdir());
    const handoff = verify(sideA(pair), sideB(pair));
    expect(handoff.paths.a).toEqual({
      hops: [PAIR.entry_hop.assertion_id, PAIR.a.second_hop_calls.assertion_id], leaf_object: "route_blue",
    });
    expect(handoff.paths.b).toEqual({
      hops: [PAIR.entry_hop.assertion_id, PAIR.b.second_hop_calls.assertion_id], leaf_object: "route_green",
    });
    for (const which of ["a", "b"] as const) {
      const tables = sideTables(pair, which);
      const byHop = new Map(tables.assertions.map((r) => [r["assertion_id"] as string, r]));
      for (const id of handoff.paths[which].hops) expect(byHop.get(id)).toBeDefined();
      const backend = backendOf(tables)[0]!;
      expect(backend["subject_id"]).toBe("route_dispatch");
      expect(backend["object_entity_id"]).toBe(handoff.paths[which].leaf_object);
      expect(tables.evidence.find((e) => e["evidence_id"] === backend["evidence_version"]))
        .toMatchObject({ slice_sha256: PAIR[which].backend.evidence_slice_sha256 });
    }
  });
});

describe("C08 paired refusals", () => {
  it("withdrawal with a surviving support: withdrawing one of two independent A supports leaves the other eligible", () => {
    const pair = buildPairRepo(workdir());
    const mirrorRef = "tiny:src/mirror/route.ts";
    const mirrorBytes = Buffer.from(`// mirrored copy of src/route.ts\n${pair.routeABytes.toString("utf8")}`, "utf8");
    const mirror = backendSupport(mirrorBytes, mirrorRef, "tiny-backend-mirror");
    const tablesA = sideTables(pair, "a", [mirror.support], {
      sources: [{ source_ref: mirrorRef, raw_sha256: sha(mirrorBytes), source_version: pair.a.commit, bytes: mirrorBytes }],
      fragments: [{ fragment_id: "tiny-backend-mirror", producer: PRODUCER, derivation_version: DERIVATION }],
    });
    const backs = backendOf(tablesA);
    expect(backs).toHaveLength(2);
    expect(new Set(backs.map((r) => r["fact_key"])).size).toBe(1);
    const handoff = verify(sideA(pair, tablesA), sideB(pair), { side: "a", assertion_id: backs[0]!.assertion_id as string });
    expect(handoff.withdrawn).toEqual({
      side: "a", assertion_id: backs[0]!.assertion_id, surviving_assertion_ids: [backs[1]!.assertion_id],
    });
    // Withdrawing the sole B support empties the slot, so the pair is refused.
    const backB = backendOf(sideTables(pair, "b"))[0]!;
    refused(() => verify(sideA(pair), sideB(pair), { side: "b", assertion_id: backB.assertion_id as string }), "withdrawal-survivor");
    // A withdrawal must name a backend assertion of that side.
    const entryId = PAIR.entry_hop.assertion_id as string;
    refused(() => verify(sideA(pair), sideB(pair), { side: "a", assertion_id: entryId }), "withdrawal-target");
  });

  it("zero mixed pins: a foreign template pin on either side, or a forged pin argument, is refused", () => {
    const pair = buildPairRepo(workdir());
    const good = verify(sideA(pair), sideB(pair));
    expect(good.mixed_pins).toBe(0);
    const foreign = sha("foreign template");
    refused(() => verify(sideA(pair), { ...sideB(pair), template_pin: foreign }), "mixed-pin");
    refused(() => verify({ ...sideA(pair), template_pin: foreign }, sideB(pair)), "mixed-pin");
    refused(() => verifyPairedHandoff({
      pin: { ...PIN, templateDigestSha256: foreign }, entry: ENTRY, a: sideA(pair), b: sideB(pair),
    }), "bad-pin");
  });

  it("refuses an entry hop that moved, a slot that did not persist, and a backend fact that was reused", () => {
    const pair = buildPairRepo(workdir());
    const tamperB = (mutate: (tables: AssertionTables) => void): PairSide => {
      const tables = structuredClone(sideTables(pair, "b")) as AssertionTables;
      mutate(tables);
      return sideB(pair, tables);
    };
    refused(() => verify(sideA(pair), tamperB((t) => {
      const row = t.assertions.find((r) => r["assertion_id"] === PAIR.entry_hop.assertion_id)!;
      row["evidence_version"] = sha("moved entry evidence");
    })), "entry-moved");
    refused(() => verify(sideA(pair), tamperB((t) => {
      for (const row of t.assertions) if (row["predicate"] === "default_backend") row["slot_key"] = sha("other slot");
    })), "slot-moved");
    refused(() => verify(sideA(pair), tamperB((t) => {
      for (const row of t.assertions) if (row["predicate"] === "default_backend") {
        row["fact_key"] = PAIR.a.backend.fact_key; row["object_entity_id"] = "route_blue";
      }
    })), "backend-fact");
  });

  it("refuses a missing backend, a missing second-hop calls path, and a split index without both train and dev", () => {
    const pair = buildPairRepo(workdir());
    const noBackend = projectAssertionRows(callsSupports("green", pair.routeBBytes, pair.b.commit), contextFor(pair.routeBBytes, pair.b.commit));
    refused(() => verify(sideA(pair), sideB(pair, noBackend)), "backend-missing");
    const noCalls = sideTables(pair, "b");
    noCalls.assertions = noCalls.assertions.filter((r) =>
      !(r["predicate"] === "calls" && r["subject_id"] === "route_dispatch"));
    refused(() => verify(sideA(pair), sideB(pair, noCalls)), "path-missing");
    refused(() => verify(sideA(pair), { ...sideB(pair), split: "train", group: group("train") }), "index-split");
    refused(() => verify({ ...sideA(pair), release_id: DIGEST_B }, sideB(pair)), "bad-side");
  });
});

describe("C08 train/dev index and CLI", () => {
  it("delivers the permitted train and dev manifests as one (group, release_id, source_plan_digest) entry each, bound in the handoff", () => {
    const pair = buildPairRepo(workdir());
    const handoff = verify(sideA(pair), sideB(pair));
    expect(handoff.index).toEqual({
      train: [{ group: group("train"), release_id: DIGEST_A, source_plan_digest: PLAN_A }],
      dev: [{ group: group("dev"), release_id: DIGEST_B, source_plan_digest: PLAN_B }],
    });
    expect(handoff.template_pin).toBe(BACKEND_TEMPLATE_DIGEST);
    expect(handoff.schema).toBe("engram_corpus_paired_handoff_v1");
  });

  it("the CLI paired-handoff command emits one JSON handoff on stdout and refuses a mixed pin", async () => {
    const pair = buildPairRepo(workdir());
    const dir = workdir();
    const writeSide = (name: string, side: PairSide) => {
      const path = join(dir, name);
      writeFileSync(path, JSON.stringify(side));
      return path;
    };
    const pinPath = join(dir, "pin.json");
    writeFileSync(pinPath, JSON.stringify(PIN));
    const aPath = writeSide("a.json", sideA(pair));
    const bPath = writeSide("b.json", sideB(pair));
    const runCli = async (...args: string[]) => {
      let out = "";
      const write = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: string | Uint8Array) => { out += String(chunk); return true; }) as typeof process.stdout.write;
      try {
        // The commands entry reaches src/graph.ts -> engram-memory/dist: this case needs a built dist.
        const { registerCorpusCommands } = await import("../../src/corpus/commands.js");
        const program = new Command();
        program.exitOverride();
        registerCorpusCommands(program);
        await program.parseAsync(["node", "engram", "projection", "paired-handoff", ...args]);
      } finally { process.stdout.write = write; }
      return out;
    };
    const savedExit = process.exitCode;
    try {
      const okText = await runCli(aPath, bPath, "--pin", pinPath);
      const ok = JSON.parse(okText.trim()) as Record<string, any>;
      expect(ok.body).toMatchObject({ schema: "engram_corpus_paired_handoff_v1", mixed_pins: 0 });
      expect(ok.body).not.toHaveProperty("disposition");
      expect(ok.body.entry.assertion_id).toBe(PAIR.entry_hop.assertion_id);
      expect(ok.receipt_digest).toBe(ok.body.digest);
      expect(process.exitCode ?? 0).toBe(0);
      const badPath = writeSide("b-foreign.json", { ...sideB(pair), template_pin: sha("foreign template") });
      const badText = await runCli(aPath, badPath, "--pin", pinPath);
      const bad = JSON.parse(badText.trim()) as Record<string, any>;
      expect(bad.body.disposition).toBe("refused");
      expect(bad.body.diagnostics.join("\n")).toContain("corpus-paired-mixed-pin");
      expect(process.exitCode).toBe(1);
      // The exported runner agrees with the CLI surface on the same bytes.
      expect(runPairedHandoff({ aPath, bPath, pinPath }).exitCode).toBe(0);
    } finally { process.exitCode = savedExit; }
  });
});
