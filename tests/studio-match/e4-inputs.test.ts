import { expect, it } from "vitest";
import { READ_BOUNDS } from "../../src/diagram-pivot/bounds.js";
import { buildOfflineArchive, readOfflineArchive, type ArchiveInput } from "../../src/studio-match/archive.js";
import { approved, fixture, refused } from "./e4-fixtures.js";
import { refused as reviewRefused } from "./e3-fixtures.js";

const invalid = (run: () => unknown) => refused(run, "invalid_input", "invalid_payload");

it("closes the host request and never evaluates ignored evolution or hostile accessors and proxies", () => {
  const base = fixture();
  const touch = () => { throw new Error("host code ran"); };
  const withAccessor = { ...base, get scope() { return touch(); } };
  invalid(() => buildOfflineArchive(withAccessor));
  invalid(() => buildOfflineArchive(new Proxy(base, { ownKeys: touch })));
  invalid(() => buildOfflineArchive({ ...base, [Symbol("hidden")]: true }));
  invalid(() => buildOfflineArchive({ ...base, path: "/home/private" } as ArchiveInput));
  const { reviewed: omitted, ...rest } = base;
  invalid(() => buildOfflineArchive(rest as ArchiveInput));
  invalid(() => buildOfflineArchive(base, { unknown: true } as never));
  invalid(() => buildOfflineArchive(base, { includeEvolution: "yes" } as never));
  invalid(() => buildOfflineArchive({ ...base, ontology: new Proxy(base.ontology, {}) }));
  invalid(() => buildOfflineArchive({ ...base, scope: "\ud800" }));
  const cycle = { ...base.ontology, self: {} };
  cycle.self = cycle;
  invalid(() => buildOfflineArchive({ ...base, ontology: cycle }));
  const deferred = { ...base, evolution: new Proxy(base.evolution!, { ownKeys: touch }) };
  expect(readOfflineArchive(buildOfflineArchive(deferred)).manifest.members.map(row => row.name)).toEqual(["ontology.json"]);
  invalid(() => buildOfflineArchive(deferred, { includeEvolution: true }));
});

it("binds provenance to pins and replay and does not admit a forged reviewed result", () => {
  const base = fixture();
  const pin = base.inventories[0]!;
  for (const change of [
    { scope: "/home/private" }, { engramVersion: "arbitrary" }, { inventories: {} },
    { engramVersion: ["0.33.0"] }, { inventories: [{ ...pin, digest: ["a".repeat(64)] }] },
    { inventories: [pin, pin] }, { inventories: [{ ...pin, source: "file:///private" }] },
    { inventories: [{ ...pin, revision: "C:\\secret" }] }, { inventories: [{ ...pin, digest: "x" }] },
  ]) invalid(() => buildOfflineArchive({ ...base, ...change, ontology: { ...base.ontology, links: [] } } as ArchiveInput));
  const good = approved();
  reviewRefused(() => buildOfflineArchive({ ...good, log: [{ ...good.log[0]!, seq: 2 }] }), "invalid_sequence");
  refused(() => buildOfflineArchive({ ...good, reviewed: { ...good.reviewed, decisionDigest: "0".repeat(64) } }),
    "invalid_input", "invalid_review_binding");
  refused(() => buildOfflineArchive({ ...good, reviewed: { ...good.reviewed, aliases: [] } }),
    "invalid_input", "invalid_review_binding");
});

it("refuses malformed ontology declarations, fields, links, roles and undeclared evidence", () => {
  const input = fixture();
  const { ontology } = input;
  const [rel] = ontology.links;
  const [predicate] = ontology.predicates;
  const [evidence] = rel!.evidence;
  const [service, entity] = ontology.entities;
  const check = (patch: object) => invalid(() => buildOfflineArchive({ ...input, ontology: { ...ontology, ...patch } }));
  for (const change of [
    { profile: "" }, { classes: null }, { classes: [{ id: "", fields: [] }] },
    { classes: [{ id: "business-service", fields: [false] }] },
    { classes: [{ id: "business-service", fields: ["__proto__"] }] },
    { classes: [{ id: "business-service", fields: ["x", "x"] }] },
    { classes: [...ontology.classes, ontology.classes[0]] },
  ]) check({ ...change, entities: [], links: [] });
  for (const roles of [["source"], ["source", 0], ["source", "source"]]) {
    check({ predicates: [{ ...predicate, roles }], links: [] });
  }
  for (const patch of [
    { id: "" }, { label: "" }, { label: "   " }, { type: "missing" },
    { fields: [] }, { fields: null }, { fields: 1 }, { fields: { tier: "   " } },
    { fields: { privateRow: "A1 data" } }, { fields: { tier: { hidden: "raw row" } } },
  ]) check({ entities: [service, { ...entity, ...patch }], links: [] });
  check({ entities: [...ontology.entities, entity] });
  for (const patch of [
    { id: "" }, { grade: "Made-up" }, { type: "missing" }, { qualifiers: { extra: true } },
    { ends: [] }, { ends: [{ role: "target", entity: "B1" }, rel!.ends[1]] },
    { ends: [{ role: "source", entity: "missing" }, rel!.ends[1]] },
    { evidence: [evidence, evidence] },
  ]) check({ links: [{ ...rel, ...patch }] });
  check({ links: [rel, rel] });
  for (const patch of [
    { id: "" }, { locator: "path \\\\host\\share" }, { digest: "?" }, { revision: "v2" }, { field: "RawData" },
    { rawSourceRow: ["private"] }, { source: "private-comparison" },
  ]) check({ links: [{ ...rel, evidence: [{ ...evidence, ...patch }] }] });
});

it("validates the optional evolution handles", () => {
  const base = fixture();
  for (const evolution of [
    { ...base.evolution, comparisonId: "" }, { ...base.evolution, snapshots: [] },
    { ...base.evolution, snapshots: [{ id: "/private", digest: "a".repeat(64) }] },
    { ...base.evolution, snapshots: [{ id: "x", digest: "bad" }] },
    { ...base.evolution, snapshots: [...base.evolution!.snapshots, ...base.evolution!.snapshots] },
  ]) invalid(() => buildOfflineArchive({ ...base, evolution } as ArchiveInput, { includeEvolution: true }));
});

it("closes input and output size failures", () => {
  const base = fixture();
  const giant = "x".repeat(READ_BOUNDS.archive.inflatedPerEntryBytes);
  const entities = [{ id: "S1", type: "business-service", label: giant, fields: {} }, base.ontology.entities[1]!];
  refused(() => buildOfflineArchive({ ...base, ontology: { ...base.ontology, entities } }), "invalid_input", "archive_limit");
  refused(() => readOfflineArchive(new Uint8Array(READ_BOUNDS.file.bytes + 1)), "integrity_failure", "read_limit");
});

it("refuses non-byte inputs and detached buffers", () => {
  refused(() => readOfflineArchive(null as never), "integrity_failure", "unreadable_zip");
  const detached = new Uint8Array(1);
  structuredClone(detached.buffer, { transfer: [detached.buffer] });
  refused(() => readOfflineArchive(detached), "integrity_failure", "unreadable_zip");
});

it("allows ordinary labels and fields while filtering anchored host paths on locators and handles", () => {
  const input = fixture();
  const { ontology } = input;
  const [service, entity] = ontology.entities;
  const [rel] = ontology.links;
  const [evidence] = rel!.evidence;
  const reviewSamples = ["Input / Output", "A (/etc/passwd)", "A (/x)", "see C:/x", "~/secret", "../../etc/x", "a/home/u/x", "a,/b", "a@/etc/x", "a`/etc/x"];
  for (const textValue of reviewSamples) {
    const built = buildOfflineArchive({
      ...input,
      ontology: { ...ontology, entities: [service!, { ...entity!, label: textValue, fields: { tier: textValue } }], links: [] },
    });
    const out = readOfflineArchive(built).ontology.entities.find(row => row.id === "B1")!;
    expect(out.label).toBe(textValue);
    expect(out.fields.tier).toBe(textValue);
  }
  for (const locator of ["Input / Output", "a/home/u/x", "AB/12", "https://example.org/a", "a-/etc/x", "2026-01-01/2026-12-31"]) {
    const built = buildOfflineArchive({
      ...input,
      ontology: { ...ontology, links: [{ ...rel!, evidence: [{ ...evidence!, locator }] }] },
    });
    expect(readOfflineArchive(built).ontology.links[0]!.evidence[0]!.locator).toBe(locator);
  }
  for (const locator of [
    "/etc/private", "A (/etc/passwd)", "A (/x)", "~/secret", "../../etc/x", "./local",
    "see C:/x", "C:\\secret", "\\\\host\\share", "file:///private",
    "see:/etc/passwd", "[/etc/x]", "a;/etc/x", "x|/etc/x", "docs\\..\\..\\x",
    "a,/etc/x", "a,/b", "{/etc/x}", "<~/x>", "]/etc/x", "}/etc/x", ">/etc/x", "a@/etc/x", "a`/etc/x",
  ]) {
    invalid(() => buildOfflineArchive({
      ...input, ontology: { ...ontology, links: [{ ...rel!, evidence: [{ ...evidence!, locator }] }] },
    }));
  }
});
