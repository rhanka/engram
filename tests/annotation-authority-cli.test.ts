import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { expect, it, vi } from "vitest";
import { captureAnnotationDocuments } from "../src/annotation-authority/collection.js";
import { registerAnnotationAuthorityCommands } from "../src/annotation-authority/commands.js";
import type { GraphNode } from "../src/types.js";

it("captures two texts, lists the deciding function, decides and reads the fact with no application", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-cli-test-"));
  const output = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    writeFileSync(join(root, "engram.yaml"), "profile:\n  path: profile.json\ninputs:\n  corpus: [.]\n");
    writeFileSync(join(root, "profile.json"), JSON.stringify({
      id: "harbour", version: "1.0.0", metamodel_version: "engram.metamodel/v1", node_types: { Permit: {} },
      annotation_authority: {
        requires: { id: "annotation-trust-feedback", version: "0.2.3" },
        root: { area: "harbour", function: "editor" },
        claim_kinds: { duration: { on: "Permit", value: "days", compare: "exact",
          area_from: "everywhere", period_from: "timeless" } },
      },
    }));
    const node = (source_file: string, days: number): GraphNode => ({
      id: "permit", label: "Permit", file_type: "document", node_type: "Permit", source_file, days,
      citations: [{ source_file, quote: `${days} days` }],
    });
    captureAnnotationDocuments(root, join(root, ".engram"), [
      { edges: [], nodes: [node("guide.md", 30)] }, { edges: [], nodes: [node("notice.md", 45)] },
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
