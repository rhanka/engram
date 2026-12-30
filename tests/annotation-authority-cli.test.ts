import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { expect, it, vi } from "vitest";
import { captureAnnotationDocuments, readClaimDocuments } from "../src/annotation-authority/collection.js";
import { openRepositoryAnnotationAuthority } from "../src/annotation-authority/repository.js";
import { registerAnnotationAuthorityCommands } from "../src/annotation-authority/commands.js";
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
        area_from: "everywhere", period_from: "timeless", fields: { to: "valid_to" } } },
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
    const chosen = question.evidence.sides.find((position: { value: number }) => position.value === 30);
    await run("decide", question.stream.subjectRef, question.stream.slot, `prevails/${chosen.id}`, "--version",
      question.subjectVersion, "--revision", String(list.revision), "--actor", "reviewer", "--function", "editor");
    expect(await run("fact", "permit", "duration")).toMatchObject({ state: "decided", values: [30] });
  } finally {
    output.mockRestore();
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
