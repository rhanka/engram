import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OEF_NAMESPACE } from "../src/diagram-pivot/oef/oef-detect.js";
import { syntheticOefXml } from "../src/diagram-pivot/oef/oef-gate-witnesses.js";
import { projectOef } from "../src/diagram-pivot/oef/oef-map.js";
import { writeOefProjection } from "../src/diagram-pivot/oef/oef-write.js";
import { SPARX_NOT_COVERED } from "../src/diagram-pivot/sparx-carrier.js";
import { writeXmi } from "../src/diagram-pivot/xmi/xmi-write.js";
import { hasUnresolvedImport, requiresModule, specifiers } from "./diagram-pivot/gate-scan.js";

const filename = "engram-sparx-verify.mjs";
const builder = resolve("scripts/build-sparx-verify-runner.mjs");
const exclusions = "notCovered " + SPARX_NOT_COVERED.join(", ") + "\n";
let dir: string;

function build(folder: string, relativePath = false) {
  const out = join(dir, folder);
  execFileSync(process.execPath, [builder, relativePath ? relative(process.cwd(), out) : out], { cwd: dir });
  expect(readdirSync(out).sort()).toEqual([filename, filename + ".sha256"]);
  const file = join(out, filename);
  const bytes = readFileSync(file);
  const digest = createHash("sha256").update(bytes).digest("hex");
  expect(readFileSync(file + ".sha256", "utf8")).toBe(digest + "  " + filename + "\n");
  return bytes;
}

beforeAll(() => {
  mkdirSync("build", { recursive: true });
  dir = mkdtempSync(resolve("build/sparx-test-"));
  build("first");
  copyFileSync(join(dir, "first", filename), join(dir, filename));
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

it("reproduces identical bytes and sidecar under a repo-relative path from a different cwd", () => {
  const bytes = build("second", true);
  expect(bytes.equals(readFileSync(join(dir, filename)))).toBe(true);
  expect(bytes.length).toBeLessThanOrEqual(512 * 1024);
});

it("imports only local I/O and hashing built-ins and uses no global network client", () => {
  const js = readFileSync(join(dir, filename), "utf8");
  expect([...specifiers(js)].sort()).toEqual(["node:crypto", "node:fs"]);
  expect(hasUnresolvedImport(js)).toBe(false);
  expect(requiresModule(js)).toBe(false);
  expect(js).not.toMatch(/\b(?:fetch|WebSocket|EventSource|XMLHttpRequest|getBuiltinModule)\b/);
});

function run(args: string[], code: number): string {
  const result = spawnSync(process.execPath, [filename, ...args], { cwd: dir, encoding: "utf8" });
  expect(result.stderr).toBe("");
  expect(result.status, result.stdout).toBe(code);
  expect(result.stdout.endsWith(exclusions)).toBe(true);
  return result.stdout;
}

function verify(name: string, xml: string, code: number): string {
  writeFileSync(join(dir, name), xml);
  return run([name], code);
}

function exported(format: string) {
  const profile = "archimate@2";
  const written = format === "xmi" ? writeXmi({
    profile, views: [],
    elements: ["Alpha", "Beta"].map(entity => ({ entity, profile, type: "application-component", name: entity, attributes: {}, parts: [] })),
    relations: [{ relation: "link", profile, type: "flow", name: "flows", attributes: {},
      ends: [{ role: "source", entity: "Alpha" }, { role: "target", entity: "Beta" }] }],
  }, { carrier: true }) : writeOefProjection(projectOef(syntheticOefXml()), { carrier: true });
  if (written.status !== "ok") throw new Error(JSON.stringify(written.diagnostics));
  return new TextDecoder().decode(written.bytes);
}

describe.each([
  { format: "xmi", path: "export with spaces.oef", count: 3, name: "Alpha" },
  { format: "oef", path: "exchange.xmi", count: 5, name: "Kernel" },
])("$format by content", ({ format, path, count, name }) => {
  const xml = exported(format);
  it("prints every D5 row, counts, actual digest and exclusions", () => {
    const report = verify(path, xml, 0);
    const digest = /engram-carrier\/0\.1 ([0-9a-f]{64})/.exec(xml)![1];
    expect(report).toContain("present=" + count + " missing=0 extra=0 hash-mismatch=0\ncarrier " + digest + "\n" + exclusions);
    expect(report.match(/^present element k1\w+ /gm)).toHaveLength(format === "xmi" ? 2 : 3);
    expect(report.match(/^present connector k1\w+ /gm)).toHaveLength(format === "xmi" ? 1 : 2);
  });
  it("reports a renamed record as a hash mismatch", () => {
    const report = verify(path, xml.replace(name, "Changed"), 1);
    expect(report).toMatch(/^hash-mismatch element k1\w+ Changed$/m);
    expect(report).toContain("present=" + (count - 1) + " missing=0 extra=0 hash-mismatch=1");
  });
  it("distinguishes a stripped carrier with tags left behind from corrupt content", () => {
    const stripped = xml.replace(/<packagedElement [^>]*name="engram-carrier"[^>]*\/>/, "")
      .replace(/<element [^>]*name="engram-carrier"[^>]*>.*?<\/element>/s, "")
      .replace(/<element [^>]*><name>engram-carrier<\/name>.*?<\/element>/s, "");
    expect(stripped).not.toContain("engram-carrier");
    expect(stripped).toContain("engram_id");
    expect(verify(path, stripped, 2)).toBe("carrier-missing\n" + exclusions);
    const invalid = format === "xmi" ? stripped.replace(/ stereotype="ArchiMate_[^"]+"/, "")
      : stripped.replace(/source="[^"]+"/, 'source="unknown"');
    const refused = verify(path, invalid, 2);
    expect(refused).toMatch(/^refused\n/);
    expect(refused).not.toContain("present=");
    const damaged = xml.replace(/(engram-carrier\/0\.1 )(\w)/, (_, marker, hex) => marker + (hex === "0" ? "1" : "0"));
    const report = verify(path, damaged, 2);
    expect(report).toMatch(/^carrier-unverified\n/);
    expect(report).not.toContain("present=");
  });
});

it("reports a connector without either tag as extra and its sealed row as missing", () => {
  const xml = exported("oef").replace(/(<relationship [^>]*>.*?)<properties>.*?<\/properties>/s, "$1");
  expect(verify("untagged.xml", xml, 1)).toContain("present=4 missing=1 extra=1 hash-mismatch=0");
});

it("exits 1 for a missing connector alone", () => {
  const xml = exported("xmi").replace(/<packagedElement [^>]*name="flows">.*?<\/packagedElement>/s, "")
    .replace(/<connector [^>]*name="flows">.*?<\/connector>/s, "");
  const report = verify("deleted.xml", xml, 1);
  expect(report).toMatch(/^missing connector k1\w+ flows$/m);
  expect(report).toContain("present=2 missing=1 extra=0 hash-mismatch=0");
});

it("exits 1 for an extra element alone", () => {
  const extra = '<element identifier="added" xsi:type="Node"><name>Added</name></element>';
  const report = verify("added.xml", exported("oef").replace("</elements>", extra + "</elements>"), 1);
  expect(report).toMatch(/^extra element \S+ Added$/m);
  expect(report).toContain("present=5 missing=0 extra=1 hash-mismatch=0");
});

it("joins tool-issued OEF identifiers within one export and refuses duplicates", () => {
  const xml = exported("oef");
  const ids = [...xml.matchAll(/<element identifier="([^"]+)"/g)].map(m => m[1]!);
  expect(verify("fresh.xml", xml.replaceAll(ids[0]!, "tool-id"), 0)).toContain("present=5");
  expect(verify("duplicate.xml", xml.replaceAll(ids[0]!, ids[1]!), 2)).toMatch(/^refused\n/);
});

it("refuses bad arguments, unreadable input, malformed XML and unpinned or unadmitted content", () => {
  for (const args of [[], ["absent"], ["a", "b"]]) expect(run(args, 2)).toMatch(/^refused\n/);
  const xmi = exported("xmi");
  const location = ' xsi:schemaLocation="' + OEF_NAMESPACE + ' 2.0/archimate3_Model.xsd"';
  const oef = exported("oef").replace("<model ", "<model" + location + " ");
  for (const xml of ["<broken", "<model/>", oef, xmi.replace("2.5.1", "2.4.1"), xmi.replace("</uml:Model>", "<unknown/></uml:Model>")]) {
    expect(verify("invalid.xml", xml, 2)).toMatch(/^refused\n/);
  }
});

it("rejects paths outside build/", () => {
  mkdirSync(".tmp", { recursive: true });
  const outside = mkdtempSync(resolve(".tmp/sparx-test-"));
  try {
    const link = join(dir, "link");
    symlinkSync(outside, link, "dir");
    for (const path of [outside, "build/../" + relative(process.cwd(), outside), join(link, "nested")]) {
      const result = spawnSync(process.execPath, [builder, path], { encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("outside build/");
    }
    expect(readdirSync(outside)).toEqual([]);
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});
