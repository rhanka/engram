import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { expect, it, vi } from "vitest";
import { captureAnnotationDocuments, readClaimDocuments } from "../src/annotation-authority/collection.js";
import * as collection from "../src/annotation-authority/collection.js";
import { openRepositoryAnnotationAuthority } from "../src/annotation-authority/repository.js";
import { registerAnnotationAuthorityCommands } from "../src/annotation-authority/commands.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";
import { conflictQuestion } from "../src/annotation-authority/settlement.js";
import type { GraphNode } from "../src/types.js";
import { main } from "../src/cli.js";

function writeProject(root: string): void {
  writeFileSync(join(root, "engram.yaml"), "profile:\n  path: profile.json\ninputs:\n  corpus: [.]\n");
  writeFileSync(join(root, "profile.json"), JSON.stringify({
    id: "harbour", version: "1.0.0", metamodel_version: "engram.metamodel/v1", node_types: { Permit: {} },
    annotation_authority: {
      requires: { id: "annotation-trust-feedback", version: "0.2.3" },
      root: { area: "harbour", function: "editor" },
      claim_kinds: { duration: { on: "Permit", value: "days", compare: "exact",
        area_from: "everywhere", period_from: "timeless", fields: { from: "valid_from", to: "valid_to" } } },
    },
  }));
}

const permit = (source_file: string, days: number, valid_to?: string): GraphNode => ({
  id: "permit", label: "Permit", file_type: "document", node_type: "Permit", source_file, days,
  citations: [{ source_file, quote: `${days} days` }], ...(valid_to ? { valid_to } : {}),
});

it("captures two texts, lists the deciding function, decides and reads the fact with no application", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-cli-test-"));
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeProject(root);
    captureAnnotationDocuments(root, join(root, ".engram"), [
      { edges: [], nodes: [permit("guide.md", 30)] }, { edges: [], nodes: [permit("notice.md", 45)] },
    ]);
    const run = async (...args: string[]) => {
      const program = new Command();
      registerAnnotationAuthorityCommands(program);
      await program.parseAsync(["annotation-authority", ...args, "--root", root], { from: "user" });
      return JSON.parse(output.mock.lastCall![0]);
    };
    const list = await run("sync");
    const { question, answer } = list.questions[0];
    expect(answer.deciders).toEqual(["editor"]);
    expect(question.citations.map((citation: { quote: string }) => citation.quote).sort()).toEqual(["30 days", "45 days"]);
    const noteArgs = ["note", question.stream.subjectRef, question.stream.slot, "Check the original permit",
      "--version", question.subjectVersion, "--revision", String(list.revision), "--actor", "visitor",
      "--request-id", randomUUID()];
    const note = await run(...noteArgs);
    expect(await run(...noteArgs)).toEqual(note);
    expect(await run("trail", question.stream.subjectRef, question.stream.slot)).toContainEqual(note.records[0]);
    expect(note.records[0].entry).toMatchObject({ stream: { slot: expect.stringMatching(/^note\//) },
      action: { kind: "assert", value: { kind: "note", text: "Check the original permit" } } });
    expect(await run("trail", question.stream.subjectRef, note.records[0].entry.stream.slot)).toEqual(note.records);
    expect(await run("list")).toMatchObject({ questions: [{ answer: { state: "awaiting-decision" } }] });
    const chosen = question.evidence.sides.find((position: { value: number }) => position.value === 30);
    await run("decide", question.stream.subjectRef, question.stream.slot, `prevails/${chosen.id}`, "--version",
      question.subjectVersion, "--revision", String(note.revision), "--actor", "reviewer", "--function", "editor");
    expect(await run("fact", "permit", "duration")).toMatchObject({ state: "decided", values: [30] });
  } finally {
    output.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

it("keeps incomplete dates visible without disrupting sync for valid claims", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-invalid-period-test-"));
  try {
    writeProject(root);
    captureAnnotationDocuments(root, join(root, ".engram"), [{
      edges: [], nodes: [permit("guide.md", 30), permit("notice.md", 45), permit("draft.md", 20, "TBD"),
        permit("draft2.md", 10, "2026-02-30"), permit("draft3.md", 15, "2026-01-01T00:00:00Z")],
    }]);
    const repo = openRepositoryAnnotationAuthority(root);
    repo.sync("2026-01-01");
    expect(repo.list().questions).toMatchObject([{ question: { kind: "conflict" } }]);
    expect(repo.fact({ subject: "permit", kind: "duration", date: "2026-01-01" }).incomplete).toHaveLength(3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("syncs a withdrawn period strictly inside the surviving claim's period", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-withdrawn-period-test-"));
  try {
    writeProject(root);
    const stateDir = join(root, ".engram");
    captureAnnotationDocuments(root, stateDir, [{
      edges: [], nodes: [
        { ...permit("guide.md", 30, "2025-03-01"), valid_from: "2025-02-01" },
        { ...permit("notice.md", 45, "2025-12-31"), valid_from: "2025-01-01" },
      ],
    }]);
    const repo = openRepositoryAnnotationAuthority(root);
    const date = "2026-01-01";
    const revision = repo.sync(date);
    const { question } = repo.list(date).questions[0]!;
    repo.decide({ stream: question.stream, version: question.subjectVersion, code: "none-holds",
      actor: "editor", functions: ["editor"], revision, requestId: randomUUID() });
    captureAnnotationDocuments(root, stateDir, [], { deleted: ["guide.md"] });
    repo.sync(date);
    expect(repo.list(date).questions).toMatchObject([{ answer: { state: "reopened", previous: "none-holds" } }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it.each([false, true])("keeps scoped decisions stable on resync (legacy decision: %s)", legacy => {
  const root = mkdtempSync(join(process.cwd(), "annotation-area-windows-test-"));
  try {
    writeProject(root);
    const config = join(root, "profile.json");
    const profile = JSON.parse(readFileSync(config, "utf8"));
    profile.annotation_authority.tables = { areas: "areas", grants: "grants" };
    writeFileSync(config, JSON.stringify(profile));
    writeFileSync(join(root, "engram.yaml"), [
      "profile:", "  path: profile.json", "inputs:", "  corpus: [.]",
      "  registries: [areas.csv, grants.csv]",
    ].join("\n"));
    writeFileSync(join(root, "areas.csv"), "id,parent\nharbour,\nnorth,harbour\nsouth,harbour\n");
    writeFileSync(join(root, "grants.csv"), [
      "id,source,claimKind,area,from,to,basis_file,basis_quote,reading",
      "g1,guide.md,duration,harbour,,,act.md,Guide is authoritative,stated",
      "g2,notice.md,duration,north,2026-07-01,,act.md,Notice is authoritative,stated",
      "g3,notice.md,duration,south,,,act.md,Notice is authoritative,stated",
    ].join("\n"));
    captureAnnotationDocuments(root, join(root, ".engram"), [{
      edges: [], nodes: [permit("guide.md", 30), permit("notice.md", 45)],
    }]);
    const repo = openRepositoryAnnotationAuthority(root);
    const date = "2026-01-01";
    let revision = repo.sync(date);
    for (const { question } of repo.list(date).questions.filter(item => item.question.kind === "source-rank")) {
      revision = repo.decide({ stream: question.stream, version: question.subjectVersion, code: "reference",
        actor: "editor", functions: ["editor"], revision, requestId: randomUUID() }).revision;
    }
    if (legacy) {
      const fact = { subject: "permit", kind: "duration", area: "north", date: "2026-07-01" };
      const pair = repo.fact(fact).conflicts[0]!;
      const rule = parseAnnotationAuthority(profile)!.claim_kinds.duration!;
      const old = conflictQuestion(pair.conflict, rule, profile.id, pair.references);
      const revision = repo.publish([old], date);
      repo.decide({ stream: old.stream, version: old.subjectVersion, code: "none-holds",
        actor: "editor", functions: ["editor"], revision, requestId: randomUUID() });
      repo.sync(date);
      expect(repo.fact(fact)).toMatchObject({ state: "decided", values: [] });
      expect(repo.list(date).questions.find(({ question }) => question.stream.subjectRef === old.stream.subjectRef)?.answer)
        .toMatchObject({ state: "decided", code: "none-holds" });
      return;
    }
    repo.sync(date);
    const conflicts = repo.list(date).questions.filter(item => item.question.kind === "conflict" && item.question.area !== "harbour");
    expect(conflicts.map(item => item.question.area).sort()).toEqual(["north", "south"]);
    for (const { question } of conflicts) {
      repo.decide({ stream: question.stream, version: question.subjectVersion, code: "none-holds",
        actor: "editor", functions: ["editor"], revision: repo.journal.read().revision, requestId: randomUUID() });
    }
    const before = repo.journal.read().revision;
    expect(repo.sync(date)).toBe(before);
    expect(repo.list(date).questions.filter(item => conflicts.some(prior => prior.question.area === item.question.area
      && item.question.kind === "conflict")).map(item => item.answer.state)).toEqual(["decided", "decided"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("publishes a conflict with only upper period bounds after the overlap ends", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-windows-test-"));
  try {
    writeProject(root);
    captureAnnotationDocuments(root, join(root, ".engram"), [{
      edges: [], nodes: [permit("guide.md", 30, "2025-12-31"), permit("notice.md", 45, "2025-06-30")],
    }]);
    const repo = openRepositoryAnnotationAuthority(root);
    repo.sync("2026-01-01");
    expect(repo.list("2026-01-01").questions).toMatchObject([{ question: { kind: "conflict" } }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("lists uncompared documents found only in the graph alongside captured documents", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-coverage-test-"));
  try {
    writeProject(root);
    const stateDir = join(root, ".engram");
    captureAnnotationDocuments(root, stateDir, [{ edges: [], nodes: [permit("captured.md", 30)] }]);
    writeFileSync(join(stateDir, "graph.json"), JSON.stringify({ nodes: [
      permit("captured.md", 30), permit("not-captured.md", 45),
      { ...permit("src/index.ts", 10), file_type: "code" },
    ] }));
    expect(openRepositoryAnnotationAuthority(root).coverage()).toEqual({
      captured: ["captured.md"], notCompared: ["not-captured.md"],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("captures fragment mentions and document checksums in the target workspace", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-fragment-test-"));
  const argv = process.argv;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeProject(root);
    const stateDir = join(root, ".engram");
    mkdirSync(stateDir);
    const file = join(root, "guide.md");
    writeFileSync(file, "30 days\n");
    const fragment = join(root, "fragment.json");
    writeFileSync(fragment, JSON.stringify({
      nodes: [permit(file, 30)], edges: [], mentions: [{ id: "mention", node_id: "permit", source_file: file }],
    }));
    process.argv = ["node", "engram", "build", "--fragment", fragment, "--graph", join(stateDir, "graph.json")];
    await main();
    expect(readClaimDocuments(stateDir)).toMatchObject([{
      file: "guide.md", docSha: expect.stringMatching(/^[a-f0-9]{64}$/),
      mentions: [{ id: "mention" }],
    }]);
  } finally {
    process.argv = argv;
    log.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

it("captures assistant semantic input when the raw sidecar has no matching document", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-semantic-test-"));
  const argv = process.argv;
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeProject(root);
    const stateDir = join(root, ".engram");
    mkdirSync(stateDir);
    const file = join(root, "guide.md");
    writeFileSync(file, "30 days\n");
    const semantic = join(stateDir, ".engram_semantic.json");
    writeFileSync(semantic, JSON.stringify({
      nodes: [permit(file, 30)], edges: [], mentions: [{ id: "mention", node_id: "permit", source_file: file }],
    }));
    process.argv = ["node", "engram", "extract", root, "--semantic", semantic, "--no-cluster"];
    await main();
    expect(readClaimDocuments(stateDir)).toMatchObject([{ file: "guide.md", mentions: [{ id: "mention" }] }]);
  } finally {
    process.argv = argv;
    log.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

it("captures and prunes finalize-update claims before merging into the graph", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-finalize-update-test-"));
  try {
    writeProject(root);
    const stateDir = join(root, ".engram");
    captureAnnotationDocuments(root, stateDir, [{ edges: [], nodes: [permit("deleted.md", 30)] }]);
    const detectPath = join(stateDir, "detect.json");
    const astPath = join(stateDir, "ast.json");
    const graphPath = join(stateDir, "graph.json");
    writeFileSync(detectPath, JSON.stringify({
      files: { code: [], document: ["new.md"] }, skipped_sensitive: [], deleted_files: ["deleted.md"],
    }));
    writeFileSync(astPath, JSON.stringify({ nodes: [permit("new.md", 45)], edges: [] }));
    writeFileSync(graphPath, JSON.stringify({ nodes: [], links: [] }));
    const original = collection.captureAnnotationDocuments;
    const stop = new Error("Stopped after capturing claims and before merging");
    const capture = vi.spyOn(collection, "captureAnnotationDocuments").mockImplementation((...args) => {
      original(...args);
      throw stop;
    });
    try {
      const { main: runtime } = await import("../src/skill-runtime.js");
      await expect(runtime(["node", "skill-runtime", "finalize-update",
        "--detect", detectPath, "--ast", astPath, "--existing-graph", graphPath, "--root", root,
        "--graph-out", graphPath, "--report-out", join(stateDir, "report.md"),
        "--analysis-out", join(stateDir, "analysis.json"), "--cost-out", join(stateDir, "cost.json"),
      ])).rejects.toBe(stop);
      expect(readClaimDocuments(stateDir)).toMatchObject([{ file: "new.md", nodes: [{ days: 45 }] }]);
    } finally {
      capture.mockRestore();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
