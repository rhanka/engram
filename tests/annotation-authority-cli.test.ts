import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { expect, it, vi } from "vitest";
import { captureAnnotationDocuments, readClaimDocuments } from "../src/annotation-authority/collection.js";
import * as collection from "../src/annotation-authority/collection.js";
import { openRepositoryAnnotationAuthority } from "../src/annotation-authority/repository.js";
import { registerAnnotationAuthorityCommands } from "../src/annotation-authority/commands.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";
import { questionProposal } from "../src/annotation-authority/proposals.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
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

it("keeps scoped decisions stable on resync with a child that sorts before its parent", () => {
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
    writeFileSync(join(root, "areas.csv"), "id,parent\nharbour,\nbasin,harbour\nsouth,harbour\n");
    writeFileSync(join(root, "grants.csv"), [
      "id,source,claimKind,area,from,to,basis_file,basis_quote,reading",
      "g1,guide.md,duration,harbour,,,act.md,Guide is authoritative,stated",
      "g2,notice.md,duration,basin,2026-07-01,,act.md,Notice is authoritative,stated",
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
    repo.sync(date);
    const conflicts = repo.list(date).questions.filter(item => item.question.kind === "conflict" && item.question.area !== "harbour");
    expect(conflicts.map(item => item.question.area).sort()).toEqual(["basin", "south"]);
    for (const { question } of conflicts) {
      repo.decide({ stream: question.stream, version: question.subjectVersion, code: "none-holds",
        actor: "editor", functions: ["editor"], revision: repo.journal.read().revision, requestId: randomUUID() });
    }
    const before = repo.journal.read().revision;
    const cleared = repo.sync(date);
    expect(cleared).toBe(before);
    expect(repo.sync("2027-02-01")).toBe(cleared);
    expect(repo.list(date).questions.filter(item => item.question.kind === "conflict")).toEqual([]);
    for (const area of ["basin", "south"]) expect(repo.fact({ subject: "permit", kind: "duration", area, date: "2026-07-01" }))
      .toMatchObject({ state: "decided", values: [] });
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

it("raises passage conflicts, imports claim reviews and renders JSON-LD through the CLI", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-cli-review-"));
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeProject(root);
    const config = join(root, "profile.json");
    const profile = JSON.parse(readFileSync(config, "utf8"));
    profile.annotation_authority.claim_kinds.reality = { on: "Permit", compare: "none" };
    writeFileSync(config, JSON.stringify(profile));
    const citations = [{ source_file: "guide.md", quote: "In force" }, { source_file: "notice.md", quote: "Withdrawn" }];
    const request = join(root, "conflict.json");
    writeFileSync(request, JSON.stringify({ subject: "permit", area: "harbour", about: "reality", citations }));
    const stateDir = join(root, ".engram");
    captureAnnotationDocuments(root, stateDir, [{ edges: [], nodes: [permit("guide.md", 30)] }]);
    async function run(...args: string[]) {
      const program = new Command();
      registerAnnotationAuthorityCommands(program);
      await program.parseAsync(["annotation-authority", ...args, "--root", root], { from: "user" });
      return JSON.parse(output.mock.lastCall![0]);
    }
    const raised = await run("raise-text-conflict", request);
    expect(raised.question).toMatchObject({ scope: { area: "harbour", period: { from: null, to: null }, qualifiers: {} } });
    expect(raised.question.citations).toEqual(expect.arrayContaining(citations));
    const repo = openRepositoryAnnotationAuthority(root);
    const claim = repo.fact({ subject: "permit", kind: "duration" }).positions[0]!.claims[0]!;
    const proposal = makeQuestion({ kind: "mention", scopeRef: "harbour", area: "harbour", about: "duration",
      key: claim.id, inputs: claim.id, answers: ["record/permit"],
      evidence: { proposal: { code: "record/permit", model: "test" } } });
    const { contentDigest: _, ...entry } = questionProposal(proposal, [])!.entry;
    const body = { ...entry, stream: { scopeRef: "harbour", slot: "claim", subjectRef: claim.id }, subjectVersion: claim.id };
    const file = join(root, "claim-review.json");
    writeFileSync(file, JSON.stringify({ ...body, contentDigest: digestOfPreimage(body) }));
    expect(await run("import-claim-review", file, "--revision", String(raised.revision)))
      .toMatchObject({ records: [{ kind: "claim-review" }] });
    expect(await run("fact", "permit", "duration", "--json-ld")).toMatchObject({
      "@type": "Fact", state: "uncontested", value: [30],
    });
  } finally {
    output.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

it("lists and syncs removed-area text conflicts without losing the prior deciding right", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-cli-removed-area-"));
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeProject(root);
    const config = join(root, "profile.json");
    const profile = JSON.parse(readFileSync(config, "utf8"));
    profile.annotation_authority.claim_kinds.reality = { on: "Permit", compare: "none" };
    profile.annotation_authority.tables = { areas: "areas", rights: "rights" };
    writeFileSync(config, JSON.stringify(profile));
    writeFileSync(join(root, "engram.yaml"),
      "profile:\n  path: profile.json\ninputs:\n  corpus: [.]\n  registries: [areas.csv, rights.csv]\n");
    const areas = join(root, "areas.csv");
    writeFileSync(areas, "id,parent\nharbour,\nnorth,harbour\n");
    writeFileSync(join(root, "rights.csv"), "id,function,area,questions,about\nharbour-lead,harbour lead,harbour,conflict,all\n");
    const before = openRepositoryAnnotationAuthority(root);
    const { question, revision } = before.raiseTextConflict({ subject: "permit", area: "north", about: "reality",
      citations: [{ source_file: "guide.md", quote: "In force" }, { source_file: "notice.md", quote: "Withdrawn" }] });
    const command = { stream: question.stream, version: question.subjectVersion, code: question.answers[0]!, actor: "reviewer" };
    before.decide({ ...command, revision, functions: ["editor"], requestId: randomUUID() });

    writeFileSync(areas, "id,parent\nharbour,\n");
    const after = openRepositoryAnnotationAuthority(root);
    expect(after.list().questions).toMatchObject([{ question: { area: "north" },
      answer: { state: "reopened", previous: command.code, deciders: ["editor"] } }]);
    const program = new Command();
    registerAnnotationAuthorityCommands(program);
    await program.parseAsync(["annotation-authority", "sync", "--root", root], { from: "user" });
    expect(JSON.parse(output.mock.lastCall![0]).questions).toEqual(after.list().questions);

    const narrower = { ...command, revision: after.journal.read().revision, functions: ["harbour lead"] };
    expect(() => after.decide({ ...narrower, requestId: randomUUID() })).toThrow("narrower-right");
    expect(() => after.decide({ ...narrower, requestId: randomUUID(),
      verdict: { kind: "reject", judged: 1, reason: "contradicted" } })).toThrow("narrower-right");
    expect(after.journal.read().revision).toBe(narrower.revision);
    after.decide({ ...narrower, code: "none-holds", functions: ["editor"], requestId: randomUUID() });
    expect(after.list().questions).toMatchObject([{ answer: { state: "decided", code: "none-holds", right: "root" } }]);
  } finally {
    output.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});

it("inspects registry collisions and decides a group through the CLI", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-cli-identities-"));
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeProject(root);
    const config = join(root, "profile.json");
    const profile = JSON.parse(readFileSync(config, "utf8"));
    profile.node_types.Permit = { registry: "permits", linking: { preset: "gazetteer-exact" } };
    profile.registries = { permits: { source: "permits", id_column: "id", label_column: "label", node_type: "Permit" } };
    writeFileSync(config, JSON.stringify(profile));
    writeFileSync(join(root, "engram.yaml"), "profile:\n  path: profile.json\ninputs:\n  corpus: [.]\n  registries: [permits.csv]\n");
    writeFileSync(join(root, "permits.csv"), "id,label\nA,Same permit\nB,Same permit\n");
    async function run(...args: string[]) {
      const program = new Command();
      registerAnnotationAuthorityCommands(program);
      await program.parseAsync(["annotation-authority", ...args, "--root", root], { from: "user" });
      return JSON.parse(output.mock.lastCall![0]);
    }
    const questions = await run("inspect-identities");
    expect(questions).toMatchObject([{ kind: "identity", answers: ["distinct", "same"] }]);
    const file = join(root, "group.json");
    writeFileSync(file, JSON.stringify(questions));
    const list = await run("list");
    await run("decide-distinct", file, "--revision", String(list.revision), "--actor", "reviewer", "--function", "editor");
    expect(await run("list")).toMatchObject({ questions: [{ answer: { state: "decided", code: "distinct" } }] });
  } finally {
    output.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});
