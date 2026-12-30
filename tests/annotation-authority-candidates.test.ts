import { expect, it } from "vitest";
import { describeCandidates, chooseMention } from "../src/annotation-authority/mentions.js";
import type { RegistryRecord } from "../src/types.js";

const record = (id: string, label: string, aliases: string[], personRole: string, since: string): RegistryRecord => ({
  id, label, aliases, registryId: "people", nodeType: "Person", sourceFile: "people.csv",
  raw: { personRole, since },
});
const records = [
  record("P-014", "Ada Brenn", [], "pilot", "2019-01-01"),
  record("P-131", "Ada M. Brenn", ["Ada Brenn"], "survey clerk", "2022-03-01"),
  record("P-207", "Ada Brenn", [], "apprentice", "2026-06-01"),
];
const context = { recordColumns: { title: "personRole", from: "since" }, date: "2026-02-10",
  raw: "Ada Brenn", paragraph: "Signed by Ada Brenn, survey clerk.", proposed: "P-131",
  normalize: (text: string) => text.toLowerCase() };

it("keeps aliases, labels, title evidence and a future record visible", () => {
  const candidates = describeCandidates(records, context);
  expect(candidates.map(candidate => [candidate.record, candidate.setAside])).toEqual([
    ["P-014", null], ["P-131", null], ["P-207", "starts-after-document"],
  ]);
  expect(candidates[1]?.supports.map(reason => reason.code)).toEqual(["alias", "title", "period", "model"]);
  expect(chooseMention(candidates)).toMatchObject({ resolution: "ambiguous" });
  expect(chooseMention(describeCandidates(records, { ...context, paragraph: "Signed by Ada Brenn [P-131]." })))
    .toMatchObject({ resolution: "linked", registryRecordId: "P-131" });
});

it("keeps a model-only hint pending", () => {
  const candidates = describeCandidates(records, { ...context, raw: "the clerk", paragraph: "Signed by the clerk." });
  expect(chooseMention(candidates)).toMatchObject({ resolution: "unlinked", candidateIds: ["P-131"] });
});

it("binds quoted identifiers only to the mention they qualify", () => {
  const paragraph = "Approved by John Smith (P-999), signed by Ada Brenn.";
  const people = [...records, record("P-999", "John Smith", [], "editor", "2020-01-01")];
  expect(chooseMention(describeCandidates(people, { ...context, paragraph })))
    .toMatchObject({ resolution: "ambiguous", candidateIds: ["P-014", "P-131", "P-207"] });
  expect(chooseMention(describeCandidates(people, {
    ...context, raw: "P-131", paragraph: "Ada Brenn (P-131) and Ada Brenn (P-014)",
  }))).toMatchObject({ resolution: "linked", registryRecordId: "P-131" });
});

it.each(["P-999", "P-207"])("keeps a mention with a contradictory or future ID (%s) open", id => {
  const people = [records[0]!, records[2]!, record("P-999", "John Smith", [], "editor", "2020-01-01")];
  const candidates = describeCandidates(people, {
    ...context, proposed: undefined, paragraph: `Signed by Ada Brenn [${id}].`,
  });
  expect(candidates.find(candidate => candidate.record === "P-014")?.against).toContainEqual({ code: "id", ref: id });
  expect(candidates.find(candidate => candidate.record === id)?.supports).toContainEqual({ code: "id" });
  expect(chooseMention(candidates)).toMatchObject({ resolution: "ambiguous", registryRecordId: undefined });
  expect(chooseMention(candidates, "record/P-014")).toMatchObject({ resolution: "linked", registryRecordId: "P-014" });
});

it("finds a named area and ignores invalid record date bounds", () => {
  const pilot = { ...records[0]!, raw: { region: "North Basin", since: "2026-02-30" } };
  const [candidate] = describeCandidates([pilot], {
    ...context, proposed: undefined, area: "north", recordColumns: { area: "region", from: "since" },
    areas: [{ id: "harbour", parent: null, name: "Harbour" }, { id: "north", parent: "harbour", name: "North Basin" }],
  });
  expect(candidate).toMatchObject({ supports: [{ code: "label" }, { code: "area" }], against: [], setAside: null });
});

it("does not link an active quoted ID that contradicts the only matching name, even when that name is set aside", () => {
  const people = [records[2]!, record("P-999", "John Smith", [], "editor", "2020-01-01")];
  const candidates = describeCandidates(people, { ...context, proposed: undefined, paragraph: "Signed by Ada Brenn [P-999]." });
  expect(chooseMention(candidates)).toMatchObject({ resolution: "ambiguous", registryRecordId: undefined });
  expect(candidates.find(candidate => candidate.record === "P-207")).toMatchObject({
    setAside: "starts-after-document", against: [{ code: "id", ref: "P-999" }],
  });
});
