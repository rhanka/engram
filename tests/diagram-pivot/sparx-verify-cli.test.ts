// L7 — the `engram verify --against <file>` surface: exits 0/1/2, and the format read from content, not the name.
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Command } from "commander";
import { afterAll, expect, it } from "vitest";
import { writeXmi, type XmiWriteInput, type XmiWriteResult } from "../../src/diagram-pivot/xmi/xmi-write.js";
import { projectOef } from "../../src/diagram-pivot/oef/oef-map.js";
import { writeOefProjection } from "../../src/diagram-pivot/oef/oef-write.js";
import { syntheticOefXml } from "../../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { registerSparxVerifyCommands } from "../../src/sparx-verify-cli.js";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { main } from "../../src/cli.js";

const root = join(process.cwd(), ".tmp");
mkdirSync(root, { recursive: true });
const dir = mkdtempSync(join(root, "sparx-verify-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const dec = new TextDecoder();
const written = (result: XmiWriteResult): string => {
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  return dec.decode(result.bytes);
};
function source(): XmiWriteInput {
  return {
    profile: "archimate@2",
    elements: [
      { entity: "el-1", profile: "archimate@2", type: "application-component", name: "Alpha", attributes: {}, parts: [] },
      { entity: "el-2", profile: "archimate@2", type: "business-object", name: "Beta", attributes: {}, parts: [] },
    ],
    relations: [{ relation: "cx-1", profile: "archimate@2", type: "flow", name: "flows", attributes: {}, ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2" }] }],
    views: [], metadata: [],
  };
}
const text = written(writeXmi(source(), { carrier: true }));
const file = (name: string, body: string): string => {
  const path = join(dir, name);
  writeFileSync(path, body);
  return path;
};
const stripped = text.replace(/<packagedElement[^>]*name="engram-carrier"\/>/, "")
  .replace(/<element [^>]*name="engram-carrier"[^>]*>.*?<\/element>/, "");

interface Ran { readonly text: string; readonly exitCode: number }
async function run(...args: string[]): Promise<Ran> {
  const savedExit = process.exitCode, write = process.stdout.write.bind(process.stdout);
  let out = "";
  process.exitCode = undefined;
  process.stdout.write = ((chunk: string | Uint8Array) => { out += String(chunk); return true; }) as typeof process.stdout.write;
  try {
    const program = new Command();
    program.exitOverride();
    registerSparxVerifyCommands(program);
    await program.parseAsync(["node", "engram", "verify", ...args]);
    return { text: out, exitCode: typeof process.exitCode === "number" ? process.exitCode : 0 };
  } finally {
    process.stdout.write = write;
    process.exitCode = savedExit;
  }
}

it("exits 0 when every record is present, printing the counts and notCovered", async () => {
  const ran = await run("--against", file("untouched.xmi", text));
  expect(ran.exitCode).toBe(0);
  expect(ran.text).toContain("present=3 missing=0 extra=0 hash-mismatch=0");
  expect(ran.text).toContain("notCovered metadata.provenance");
});

it("exits 1 on a mismatch and names the record it read", async () => {
  const ran = await run("--against", file("renamed.xmi", text.replaceAll('name="Beta"', 'name="Beta renamed"')));
  expect(ran.exitCode).toBe(1);
  expect(ran.text).toContain("hash-mismatch");
  expect(ran.text).toContain("hash-mismatch=1");
});

it("exits 2 when the read is refused, with no row verdicts", async () => {
  const missing = await run("--against", file("stripped.xmi", stripped));
  expect(missing.exitCode).toBe(2);
  expect(missing.text.startsWith("carrier-missing")).toBe(true);
  expect(missing.text).not.toContain("present=");
  const garbage = await run("--against", file("notes.oef", "this is not an exchange file"));
  expect(garbage.exitCode).toBe(2);
  expect(garbage.text.startsWith("refused")).toBe(true);
});

it("reads the format from the content, so the extension is only a hint", async () => {
  expect((await run("--against", file("mislabelled.oef", text))).exitCode).toBe(0);
  const projected = projectOef(syntheticOefXml());
  if (projected.status !== "ok") throw new Error(JSON.stringify(projected.diagnostics));
  const carried = writeOefProjection(projected, { carrier: true });
  if (carried.status !== "ok") throw new Error(JSON.stringify(carried.diagnostics));
  const oef = await run("--against", file("mislabelled.xmi", dec.decode(carried.bytes)));
  expect({ exitCode: oef.exitCode, counts: oef.text.includes("present=5 missing=0 extra=0 hash-mismatch=0") }).toEqual({ exitCode: 0, counts: true });
});

it("exits 2 rather than 0 when --against names no readable file", async () => {
  const absent = await run("--against", join(dir, "absent.xmi"));
  expect(absent.exitCode).toBe(2);
  expect(absent.text.startsWith("refused")).toBe(true);
});

it("is reachable as `engram verify --against` through the CLI entry point", async () => {
  const savedArgv = process.argv, savedExit = process.exitCode, write = process.stdout.write.bind(process.stdout);
  let out = "";
  process.argv = ["node", "engram", "verify", "--against", file("entry.xmi", text)];
  process.exitCode = undefined;
  process.stdout.write = ((chunk: string | Uint8Array) => { out += String(chunk); return true; }) as typeof process.stdout.write;
  try { await main(); } finally { process.stdout.write = write; process.argv = savedArgv; }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  process.exitCode = savedExit;
  expect({ exitCode, present: out.includes("present=3 missing=0 extra=0 hash-mismatch=0") }).toEqual({ exitCode: 0, present: true });
});

it("refuses an admitted XMI without an ArchiMate stereotype even when the carrier is absent", async () => {
  const invalid = stripped.replace(/ stereotype="ArchiMate_[^"]+"/, "");
  const ran = await run("--against", file("unprojectable.xmi", invalid));
  expect(ran.exitCode).toBe(2);
  expect(ran.text).toMatch(/^refused\n/);
  expect(ran.text).toContain("carries no ArchiMate stereotype");
  expect(ran.text).not.toContain("present=");
});

it("rejects oversized files before reading and checks for regular files", async () => {
  const path = file("oversized.xmi", "");
  truncateSync(path, READ_BOUNDS.file.bytes + 1);
  expect(await run("--against", path)).toMatchObject({ exitCode: 2, text: expect.stringContaining("codec-read-too-large") });
  expect(await run("--against", dir)).toMatchObject({ exitCode: 2, text: expect.stringContaining("regular file") });
});

it("verifies an OEF with a tool-issued identifier without prior bindings", async () => {
  const result = writeOefProjection(projectOef(syntheticOefXml()), { carrier: true });
  if (result.status !== "ok") throw new Error(JSON.stringify(result.diagnostics));
  const xml = dec.decode(result.bytes), id = /<element identifier="([^"]+)"/.exec(xml)![1]!;
  const ran = await run("--against", file("tool.oef", xml.replaceAll(id, "tool-id")));
  expect(ran.exitCode).toBe(0);
  expect(ran.text).toContain("present=5");
});
