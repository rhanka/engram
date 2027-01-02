// archi@2 intent catalog + JCS mirror (ENGRAM D1 intentBindings, OQ-2).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DIAGRAM_INTENTS_1, DIAGRAM_INTENTS_1_PIN, DIAGRAM_INTENTS_0_1_0, DIAGRAM_INTENTS_PIN_0_1_0 } from "../src/ontology-guardian/archi2-intents.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { GOVERNED_PROFILES } from "../src/ontology-guardian/diagram-profiles.js";

const MIRROR = new URL("../contracts/diagram-intents-1.json", import.meta.url);
const EXPECTED_DIGEST = "9b9a6fdc8fc749eafa7b71c1b8b4843452cf22edf2c70b2248d93792bd98a8b8";
const sha256Hex = (bytes: string) => createHash("sha256").update(bytes, "utf8").digest("hex");

describe("archi@2 intent catalog (I1)", () => {
  it("keeps the JSON mirror byte-identical and deep-equal to the canonical catalog", () => {
    const raw = readFileSync(MIRROR, "utf8");
    expect(raw).toBe(canonicalBytes(DIAGRAM_INTENTS_1));
    expect(JSON.parse(raw)).toEqual(DIAGRAM_INTENTS_1);
  });
  it("recomputes the frozen pin from canonical and mirror bytes", () => {
    const raw = readFileSync(MIRROR, "utf8");
    expect(sha256Hex(canonicalBytes(DIAGRAM_INTENTS_1))).toBe(EXPECTED_DIGEST);
    expect(sha256Hex(raw)).toBe(EXPECTED_DIGEST);
    expect(DIAGRAM_INTENTS_1_PIN).toEqual({ id: "engram-diagram-intents-1", version: "1.0.0", contentDigest: EXPECTED_DIGEST });
    expect([DIAGRAM_INTENTS_1, DIAGRAM_INTENTS_1_PIN, DIAGRAM_INTENTS_1.intents, ...Object.values(DIAGRAM_INTENTS_1.intents)].every(Object.isFrozen)).toBe(true);
    expect(Object.isFrozen(DIAGRAM_INTENTS_1.intents["architecture-mixed-erd"].requiredProfiles)).toBe(true);
    expect(Object.isFrozen(DIAGRAM_INTENTS_1.intents["process-flow"].allowedProfiles)).toBe(true);
  });
  it("binds archi intents to the dossier rule sheet and keeps process-flow outside engram profiles", () => {
    const i = DIAGRAM_INTENTS_1.intents;
    expect(Object.keys(i)).toEqual(["architecture-components", "architecture-deployment", "architecture-mixed-erd", "process-flow"]);
    for (const k of ["architecture-components", "architecture-deployment", "architecture-mixed-erd"] as const) expect(i[k].ruleSheet).toBe("engram:archi2-dossier-rules@1");
    expect("ruleSheet" in i["process-flow"] || "requiredProfile" in i["process-flow"] || "requiredProfiles" in i["process-flow"]).toBe(false);
    for (const p of i["process-flow"].allowedProfiles) expect(p in GOVERNED_PROFILES || p === "archi@2").toBe(false);
  });
});

describe("intent catalog registry entry (E2)", () => {
  const packageUrl = new URL("../registry/entries.v1.json", import.meta.url);
  const raw = readFileSync(packageUrl, "utf8");
  const mirror = readFileSync(MIRROR);
  type Row = Record<string, unknown> & { kind?: unknown; assets?: { sha256: string }[] };
  const parse = () => JSON.parse(raw) as { format?: unknown; entries: Row[] };
  const catalogEntries = (entries: Row[]) => entries.filter((e) => e.kind === "ontology-intent-catalog");
  const latest = (entries: Row[]) => catalogEntries(entries).at(-1)!;

  it("appends exactly one engram-diagram-intents-1 record and keeps the package header closed", () => {
    const pkg = parse();
    expect(catalogEntries(pkg.entries)).toHaveLength(1);
    expect(Object.keys(pkg)).toEqual(["format", "entries"]);
    expect(pkg.format).toBe("sentropic.registry-package/v1");
    expect(Object.keys(latest(pkg.entries))).toEqual([
      "format", "contractVersion", "kind", "id", "name", "description", "entryVersion",
      "publisher", "compatibility", "parameters", "bindings", "assets",
    ]);
    expect(latest(pkg.entries)).toMatchObject({
      format: "sentropic.registry-entry/v1", contractVersion: "1.1.4",
      kind: "ontology-intent-catalog", id: "engram-diagram-intents-1",
      name: "engram-diagram-intents-1", entryVersion: "1.0.0",
    });
  });

  it("pins the catalog asset to the mirror bytes, the JCS digest and the catalog pin", () => {
    const entry = latest(parse().entries);
    expect(entry.assets).toEqual([
      expect.objectContaining({ path: "contracts/diagram-intents-1.json", mediaType: "application/json" }),
    ]);
    expect(entry.assets![0]).toMatchObject({
      sha256: createHash("sha256").update(mirror).digest("hex"),
    });
    expect(entry.assets![0]).toMatchObject({ sha256: DIAGRAM_INTENTS_1_PIN.contentDigest });
    expect(mirror.toString("utf8")).toBe(canonicalBytes(DIAGRAM_INTENTS_1));
    expect(entry.bindings).toEqual([
      { key: "catalog", contract: `engram:${DIAGRAM_INTENTS_1.id}#sha256=${DIAGRAM_INTENTS_1_PIN.contentDigest}`, required: true },
      { key: "rule-sheet", contract: "engram:archi2-dossier-rules@1", required: true },
    ]);
    expect(entry.parameters).toMatchObject({ schema: { $ref: `engram:${DIAGRAM_INTENTS_1.id}` }, schemaVersion: "1.0.0" });
  });

  it("binds the process-flow intent outside the governed profiles and declares no package requirement", () => {
    const entry = latest(parse().entries);
    const allowedProfiles = DIAGRAM_INTENTS_1.intents["process-flow"].allowedProfiles!;
    expect(allowedProfiles).toEqual(["bpmn@2", "process@1"]);
    for (const p of allowedProfiles) expect(p in GOVERNED_PROFILES).toBe(false);
    expect(entry.compatibility).toMatchObject({ entryContract: "1.1.4", packages: [], optionalHostFeatures: [] });
  });
});

it("keeps the 0.1.0 intent asset private and pins the draft Archi generation independently", () => {
  const bytes = readFileSync(new URL("../contracts/diagram-intents-0.1.0.json", import.meta.url), "utf8");
  expect(bytes).toBe(canonicalBytes(DIAGRAM_INTENTS_0_1_0));
  expect(sha256Hex(bytes)).toBe("2990969edfd6d1b6213f83af7423d7b6abb216319d5af16081bb7f25c18bb276");
  expect(DIAGRAM_INTENTS_PIN_0_1_0.contentDigest).toBe(sha256Hex(bytes));
  expect(DIAGRAM_INTENTS_0_1_0.profilePin).toMatchObject({ id: "archi", version: "0.3.0" });
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  expect(manifest.files).not.toContain("contracts/diagram-intents-0.1.0.json");
});
