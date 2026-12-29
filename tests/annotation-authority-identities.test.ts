import { expect, it } from "vitest";
import { auditNormalizerContracts } from "../src/entity-normalizer.js";
import { identityQuestions } from "../src/annotation-authority/identities.js";
import type { NormalizedOntologyProfile, RegistryRecord } from "../src/types.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";

const records: RegistryRecord[] = ["A", "B", "C"].map(id => ({
  id, label: "Basin keeper", aliases: [], registryId: "people", nodeType: "Person",
  partition: "harbour", sourceFile: "people.csv", raw: {},
}));
const profile = {
  id: "project", node_types: { Person: { registry: "people", linking: {} } },
} as unknown as NormalizedOntologyProfile;
const tables = buildAuthorityTables({ area: "harbour", function: "editor" }, {});

it("reports each pair before registry loading and still refuses an uncovered pair", () => {
  const inspect = (ids: string[]) => identityQuestions(records.filter(record => ids.includes(record.id)), "project", tables.snapshot);
  const normalizers = { Person: (value: string) => value.toLowerCase() };
  const questions = inspect(["A", "B", "C"]);
  expect(questions).toHaveLength(3);
  expect(questions.map(question => question.answers)).toEqual(Array(3).fill(["distinct", "same"]));
  expect(() => auditNormalizerContracts(profile, { people: records }, normalizers, ({ ids }) =>
    inspect(ids).every(question => question.stream.subjectRef !== questions[0]?.stream.subjectRef))).toThrow(/normalizer_collision/);
  expect(() => auditNormalizerContracts(profile, { people: records }, normalizers, () => true)).not.toThrow();
});
