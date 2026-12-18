import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";

mkdirSync(".tmp", { recursive: true });
const dir = mkdtempSync(".tmp/sparx-m7-");
const cli = join(dir, "m7.mjs");
const fixture = "tests/diagram-pivot/fixtures/xmi/sparx-m7-archimate.xmi";
beforeAll(() => {
  buildSync({ entryPoints: ["scripts/sparx-m7.ts"], outfile: cli, bundle: true, platform: "node", format: "esm" });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], exit: number, options: string[] = []) {
  const result = spawnSync("nice", ["-n", "19", process.execPath, ...options, cli, ...args], { encoding: "utf8" });
  expect(result.status).toBe(exit);
  expect(result.stderr).toBe("");
  const json = JSON.parse(result.stdout);
  expect(result.stdout).toBe(JSON.stringify(json) + "\n");
  return json;
}

it("sparx-m7-cli emits exactly one aggregate line", () => {
  const counts = { elements: 2, relationships: 1, views: 2, classes: 0, attributes: 0, associations: 0,
    identifiers: 6, taggedValues: 1, repeatedElements: 1, repeatedOccurrences: 2, boxes: 3, waypoints: 4 };
  expect(run([fixture], 0)).toEqual({ status: "ok", renamedClasses: 0, source: counts, roundTrip: counts,
    equal: Object.fromEntries(Object.keys(counts).map(k => [k, true])),
    boxes: { preserved: 3, total: 3 }, waypoints: { preserved: 4, total: 4 } });
});

it.each([
  ["no path", [], "codec-input-missing"],
  ["extra path", [fixture, fixture], "codec-input-missing"],
  ["directory", [dir], "codec-input-invalid"],
  ["missing file", [join(dir, "ALPHA")], "codec-read-malformed"],
] as const)("sparx-m7-cli refuses %s without echoing a path", (_, args, code) => {
  expect(run([...args], 1)).toEqual({ status: "refused", code });
});

it("sparx-m7-cli refuses over-limit files before reading", () => {
  const path = join(dir, "BETA");
  writeFileSync(path, "");
  truncateSync(path, READ_BOUNDS.file.bytes + 1);
  // Make an accidental full read of the over-limit file observable even if the XML
  // reader would eventually return the same limit code; module loading still reads.
  const trap = join(dir, "trap.mjs");
  writeFileSync(trap, `import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const read = fs.readFileSync;
    fs.readFileSync = (p, ...rest) => { if (String(p).endsWith("BETA")) throw new Error("unexpected read"); return read(p, ...rest); };
    syncBuiltinESMExports();`);
  expect(run([path], 1, ["--import", "./" + trap])).toEqual({ status: "refused", code: "codec-read-too-large" });
});

it("sparx-m7-cli omits names, documentation, diagnostics and paths from a refusal", () => {
  const path = join(dir, "GAMMA");
  writeFileSync(path, readFileSync(fixture, "utf8").replace('value="BETA"', 'ALPHA="GAMMA" value="BETA"'));
  expect(run([path], 1)).toEqual({ status: "refused", code: "codec-metadata-unknown-field" });
});

it("sparx-m7-cli exits nonzero with counts if the writer drops an identifier", () => {
  const path = join(dir, "GAMMA");
  const model = readFileSync(fixture, "utf8").replace("</uml:Model>", '<ownedComment xmi:id="ALPHA" body="BETA"/></uml:Model>');
  writeFileSync(path, model);
  const report = run([path], 1);
  expect(report).toMatchObject({ status: "refused", code: "codec-projection-incomplete",
    source: { identifiers: 7 }, roundTrip: { identifiers: 6 }, equal: { identifiers: false } });
  expect(JSON.stringify(report)).not.toMatch(/ALPHA|BETA|GAMMA|EAID|EAPK|diagnostics|message|path/);
});

it("sparx-m7-cli emits only the refusal when export stops before a comparison", () => {
  const path = join(dir, "ALPHA");
  const xml = readFileSync(fixture, "utf8").replace('value="BETA"', 'value="EAID_11111111_2222_4333_8444_000000000001"');
  writeFileSync(path, xml);
  expect(run([path], 1)).toEqual({ status: "refused", code: "codec-metadata-guid-leaked" });
});

it("sparx-m7-cli omits renamedClasses when the ERD rename fails before comparison", () => {
  // EA template editing can replace an existing name but cannot add a missing attribute.
  const path = join(dir, "unnamed.xmi");
  const xml = readFileSync("tests/diagram-pivot/fixtures/xmi/sparx-m7b-erd.xmi", "utf8")
    .replace('xmi:type="uml:Class" name="ALPHA"', 'xmi:type="uml:Class"');
  writeFileSync(path, xml);
  expect(run([path], 1)).toEqual({ status: "refused", code: "codec-projection-incomplete" });
});

it.each([
  ["one placement", 0, 0, 1],
  ["two placements", 1, 2, 2],
] as const)("sparx-m7-cli counts %s on a single diagram", (_, repeatedElements, repeatedOccurrences, boxes) => {
  const path = join(dir, "single.xmi");
  const xml = readFileSync(fixture, "utf8").replace(/<diagram name="BETA"[\s\S]*?<\/diagram>/, "")
    .replace(/<element subject="[^"]+" geometry="Left=33[^>]+\/>/, node => node.repeat(boxes));
  writeFileSync(path, xml);
  const counts = { views: 1, repeatedElements, repeatedOccurrences, boxes };
  expect(run([path], 0)).toMatchObject({ status: "ok", source: counts, roundTrip: counts });
});
