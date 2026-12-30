import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { JsonValue } from "../src/json-value.js";
import type { Claim } from "../src/annotation-authority/claims.js";
import { buildFactQuestion, readAnnotationFact, type FactContext } from "../src/annotation-authority/facts.js";
import { AnnotationFileJournal } from "../src/annotation-authority/journal.js";
import { encodeTransactions, readTransactions } from "../src/annotation-authority/journal-format.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";
import { rankQuestion } from "../src/annotation-authority/ranks.js";
import type { DecisionScope } from "../src/annotation-authority/questions.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import { decideInJournal, publishQuestions, type FileDecision } from "../src/annotation-authority/work-list.js";
import { factWorkList } from "../src/annotation-authority/fact-work-list.js";
import { parseEntry } from "../src/annotation-trust/parse.js";
import { questionProposal } from "../src/annotation-authority/proposals.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

const start = "2026-01-01", july = "2026-07-01", september = "2026-09-01", end = "2026-12-31";
const root = "harbour", north = "north", south = "south", quay = "quay";
const fact = { subject: "permit", kind: "duration" };
const areaRows = [{ id: root }, { id: north, parent: root }, { id: south, parent: root }, { id: quay, parent: north }];
const rightRows = [north, south].map(area => ({ id: area, function: area + " lead", area, questions: "conflict", about: "all" }));
const scope = (area = root, from: string | null = start, to: string | null = null, qualifiers = {}): DecisionScope =>
  ({ area, period: { from, to }, qualifiers });
const claim = (source: string, value: JsonValue, area = root, from: string | null = start, to: string | null = null,
  qualifiers: Record<string, JsonValue> = {}): Claim => ({
  ...fact, id: JSON.stringify([source, value, area, from, to, qualifiers]), source, value, area,
  period: { from, to }, qualifiers, file: source + ".md", edition: null, unit: null,
  citations: [{ source_file: source + ".md", quote: String(value) }], incomplete: [], assumedPeriod: false, replacedBy: null,
});
const grant = (id: string, source: string, area = root, from?: string, to?: string, replaces?: string) =>
  ({ id, source, area, claimKind: fact.kind, from, to, replaces, basis_file: "order.md", basis_quote: id, reading: "stated" });
const directories: string[] = [];
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const dir = mkdtempSync(join(process.cwd(), "annotation-scope-"));
  directories.push(dir);
  const journal = new AnnotationFileJournal(join(dir, "journal.jsonl"));
  const guide = claim("guide", 30), notice = claim("notice", 45);
  const profile = parseAnnotationAuthority({
    metamodel_version: "engram.metamodel/v1", node_types: { Permit: {} },
    annotation_authority: {
      requires: { id: "annotation-trust-feedback", version: "0.2.3" },
      root: { area: root, function: "editor" },
      claim_kinds: { duration: { on: "Permit", value: "duration", compare: "exact", qualifiers: ["vessel"] } },
    },
  })!;
  let tables = buildAuthorityTables(profile.root, { areas: areaRows, rights: rightRows });
  let claims = [guide, notice];
  const context = (): FactContext => ({ profile, tables, claims, scopeRef: "test", records: journal.read().records });
  const submit = (question: ReturnType<typeof buildFactQuestion>, code: string, fn = "editor", verdict?: FileDecision["verdict"]) =>
    decideInJournal(journal, tables.snapshot, { stream: question.stream, version: question.subjectVersion, code, ...(verdict ? { verdict } : {}),
      functions: [fn], actor: "reviewer", requestId: randomUUID(),
      revision: publishQuestions(journal, [question], tables.snapshot, start) });
  const answer = (where = scope(), value: JsonValue = 30, pair: [JsonValue, JsonValue] = [30, 45], fn = "editor") => {
    const question = buildFactQuestion(fact, pair, where, context());
    return submit(question, value === "none-holds" || value === "both-hold/definition"
      ? value : "prevails/" + digestOfPreimage(value), fn);
  };
  function refuse(where: DecisionScope, value: JsonValue, fn = "editor", judged?: number) {
    const question = buildFactQuestion(fact, [30, 45], where, context());
    const code = "prevails/" + digestOfPreimage(value);
    const proposed = { ...question, evidence: { ...(question.evidence as object), proposal: { code, model: "test" } } };
    if (judged === undefined) {
      publishQuestions(journal, [proposed], tables.snapshot, start);
      judged = journal.read().records.filter(record => record.kind === "act" &&
        record.frame.entry.stream.subjectRef === question.stream.subjectRef).length;
    }
    return submit(proposed, code, fn, { kind: "reject", judged, reason: "contradicted" });
  }
  return {
    answer, refuse, submit, guide, notice, profile, journal, context,
    propose(where: DecisionScope, value: JsonValue) {
      const question = buildFactQuestion(fact, [30, 45], where, context());
      publishQuestions(journal, [{ ...question, evidence: { ...(question.evidence as object),
        proposal: { code: "prevails/" + digestOfPreimage(value), model: "test" } } }], tables.snapshot, start);
    },
    replace: (...next: Claim[]) => { claims = next; },
    configure(rows: ReturnType<typeof grant>[] = [], areas = areaRows) {
      tables = buildAuthorityTables(profile.root, { areas, grants: rows, rights: rightRows.filter(right =>
        areas.some(area => area.id === right.area)) });
    },
    rank(id: string, code = "reference") { return submit(rankQuestion(tables.grants.find(row => row.id === id)!, "test"), code); },
    read(area = root, date = start, qualifiers?: Record<string, JsonValue>, records = journal.read().records) {
      return readAnnotationFact({ ...fact, area, date, qualifiers }, { ...context(), records });
    },
    expect(state: string, values: JsonValue[], area = root, date = start, qualifiers?: Record<string, JsonValue>) {
      expect(this.read(area, date, qualifiers)).toMatchObject({ state, values });
    },
    list: () => factWorkList(fact, context()).map(question => question.scope),
    question: (where: DecisionScope, pair: [JsonValue, JsonValue] = [30, 45]) =>
      buildFactQuestion(fact, pair, where, context()),
    move() { this.configure([], areaRows.map(area => area.id === quay ? { ...area, parent: south } : area)); },
  };
}

it("row 1 inherits the answer in every area and period", () => {
  const f = fixture();
  f.answer();
  for (const { id } of areaRows) for (const date of [start, july, "2027-01-01"]) f.expect("decided", [30], id, date);
  expect(f.read().conflicts[0]?.answer).toMatchObject({ state: "decided", scope: scope() });
  expect(f.list()).toEqual([]);
});

it("row 2 keeps the smaller area in either writing order", () => {
  for (const reverse of [false, true]) {
    const f = fixture();
    const answers = [() => f.answer(), () => f.answer(scope(north), 45)];
    const [first, second] = (reverse ? answers.reverse() : answers).map(answer => answer().records[0]);
    if (first?.kind !== "act" || second?.kind !== "act") throw new Error("Expected acts");
    expect(second.frame.entry.stream).toEqual(first.frame.entry.stream);
    expect(second.frame.entry.replacesHuman).toBe(1);
    f.expect("decided", [45], north); f.expect("decided", [45], quay); f.expect("decided", [30], south);
  }
});

it("row 3 lists the parent with a smaller answer already in force", () => {
  const f = fixture(); f.answer(scope(north), 45);
  f.expect("decided", [45], north); f.expect("awaiting-decision", [], south);
  expect(f.list()).toEqual([scope()]);
  expect(f.question(scope()).evidence).toMatchObject({ cells: expect.arrayContaining([
    expect.objectContaining({ area: north, state: "decided", values: [45] }),
  ]) });
});

it("row 4 keeps the stated end outside the decision scope", () => {
  const f = fixture(); f.replace(claim("guide", 30, root, start, end), f.notice); f.answer(scope(root, start, end));
  f.expect("decided", [30], north, end); f.expect("uncontested", [45], north, "2027-01-01");
});

it("row 5 uses journal order across overlapping periods in the same area", () => {
  const acts = [[scope(root, "2026-05-01", "2026-07-31"), 45], [scope(root, start, "2026-06-30"), 45],
    [scope(root, "2026-04-01", end), 30]] as const;
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const f = fixture();
    for (const index of order) f.answer(...acts[index]!);
    for (const date of [start, "2026-04-01", "2026-05-01", july, end, "2027-01-01"]) {
      const last = [...order].reverse().map(index => acts[index]!).find(([where]) =>
        where.period.from! <= date && where.period.to! >= date);
      f.expect(last ? "decided" : "awaiting-decision", last ? [last[1]] : [], south, date);
    }
  }
});

it("row 6 records local ranks as they stood when the question was answered", () => {
  for (const excluded of [false, true]) {
    const f = fixture(); f.configure([grant("local", excluded ? "guide" : "notice", north)]);
    f.rank("local", excluded ? "excluded" : "reference");
    expect(f.question(scope()).evidence).toMatchObject({ cells: expect.arrayContaining([
      expect.objectContaining({ area: north, values: [45] }),
    ]) });
    f.answer(); f.expect("decided", excluded ? [] : [30], north); f.expect("decided", [30], south);
  }
});

it("row 7 applies decisions to one qualifier and lists the other", () => {
  const f = fixture();
  f.replace(...["small", "large"].flatMap(vessel => [claim("guide", 30, root, start, null, { vessel }),
    claim("notice", 45, root, start, null, { vessel })]));
  f.answer(scope(root, start, null, { vessel: "small" }));
  f.expect("decided", [30], north, start, { vessel: "small" });
  f.expect("awaiting-decision", [], root, start, { vessel: "large" });
  expect(f.list()).toEqual([scope(root, start, null, { vessel: "large" })]);
});

it("row 8 inherits into an added area", () => {
  for (const local of [false, true]) {
    const f = fixture(); f.answer(); if (local) f.answer(scope(north), 45);
    f.configure([], [...areaRows, { id: "pier", parent: north }]); f.expect("decided", [local ? 45 : 30], "pier");
  }
});

it("row 9 reopens only the part with a new reference", () => {
  for (const code of [30, "none-holds"]) {
    const f = fixture(); f.answer(scope(), code); f.configure([grant("local", "notice", north, july)]); f.rank("local");
    f.expect("reopened", [], north, july); f.expect("decided", code === 30 ? [30] : [], north);
    f.expect("decided", code === 30 ? [30] : [], south, july); expect(f.list()).toContainEqual(scope(north, july));
  }
});

it("row 10 shows the excluded guide where the answer reopens", () => {
  for (const code of [30, "none-holds"]) {
    const f = fixture(); f.answer(scope(), code); f.configure([grant("local", "guide", north)]); f.rank("local", "excluded");
    f.expect("reopened", [], north); f.expect("decided", code === 30 ? [30] : [], south);
    expect(f.read(north).withdrawn[0]?.question.citations).toContainEqual(f.guide.citations[0]);
  }
});

it("row 11 reopens even when the new rule would agree", () => {
  for (const code of [30, "none-holds"]) {
    const f = fixture(); f.answer(scope(), code); f.configure([grant("reference", "guide")]); f.rank("reference");
    f.expect("reopened", []);
  }
});

it("row 12 reopens when a contributing grant replaces a reference", () => {
  for (const code of [30, "none-holds"]) {
    const f = fixture();
    f.configure([grant("g", "guide"), grant("n", "notice"), grant("g2", "guide", root, july, undefined, "g")]);
    f.rank("g"); f.rank("n"); f.answer(scope(), code); f.rank("g2", "contributing");
    f.expect("decided", code === 30 ? [30] : []); f.expect("reopened", [], north, july);
  }
});

it("row 13 hides the survivor after either withdrawal", () => {
  for (const kept of ["guide", "notice"] as const) for (const code of [30, "none-holds"]) {
    const f = fixture(); f.answer(scope(), code); f.replace(f[kept]); f.expect("reopened", []);
    const rejected = kept === "guide" ? f.notice : f.guide;
    f.replace(f.guide, f.notice);
    const proposal = makeQuestion({ kind: "mention", area: root, scopeRef: "test", about: fact.kind,
      key: rejected.id, inputs: rejected.id, answers: ["record/permit"],
      evidence: { proposal: { code: "record/permit", model: "test" } } });
    const { contentDigest: _unused, ...entry } = questionProposal(proposal, [])!.entry;
    const claimStream = { scopeRef: "test", slot: "claim", subjectRef: rejected.id };
    const asserted = { ...entry, stream: claimStream, subjectVersion: rejected.id };
    const refused = { ...asserted, requestId: randomUUID(), revision: 2, expectedRevision: 1,
      actor: { kind: "human", channel: "ui-select", actorRef: "editor", receiptRef: "example" },
      action: { kind: "reject", judged: 1, reason: "contradicted" }, exposure: { proposal: "shown", shown: [1] } };
    const add = [asserted, refused].map(body =>
      ({ kind: "claim-review" as const, entry: parseEntry({ ...body, contentDigest: digestOfPreimage(body) }) }));
    f.journal.transact(f.journal.read().revision, randomUUID(), "claim-review", () => add);
    f.expect("reopened", []);
  }
});

it("row 14 can confirm an absent value or set aside the original pair", () => {
  for (const code of [30, "none-holds"]) {
    const f = fixture(); f.answer(); f.replace(f.notice); f.answer(scope(), code); f.expect("decided", []);
    f.replace(f.notice, claim("log", 60)); f.answer(scope(), code);
    f.expect(code === 30 ? "awaiting-decision" : "decided", code === 30 ? [] : [60]);
  }
});

it("row 15 keeps a reopened answer after refusal of the surviving value", () => {
  for (const code of [30, "none-holds"]) for (const before of [false, true]) {
    const f = fixture(); f.answer(scope(), code); f.replace(f.notice);
    if (before) f.propose(scope(south), 45);
    f.refuse(scope(), 45);
    if (!before) f.propose(scope(south), 45);
    f.expect("reopened", []);
  }
});

it("row 16 leaves a different covered answer in force", () => {
  for (const before of [false, true]) {
    const f = fixture(); f.answer();
    if (before) f.propose(scope(south), 45);
    f.refuse(scope(north), 45);
    if (!before) f.propose(scope(south), 45);
    f.expect("decided", [30], north);
  }
});

it("row 17 reopens for every new live claim and still requires the third conflict", () => {
  for (const initial of [30, "none-holds"]) for (const third of [30, 60]) {
    const f = fixture(); f.answer(scope(), initial); f.replace(f.guide, f.notice, claim("log", third));
    f.expect("reopened", []);
    if (third === 60) {
      f.answer(); f.expect("awaiting-decision", []);
      f.answer(scope(), "none-holds"); f.expect("decided", [60]);
    }
  }
});

it("row 18 offers both reopened scopes and preserves the smaller one", () => {
  const f = fixture(); f.answer(); f.answer(scope(north), 45); f.replace(f.guide, f.notice, claim("log", 60));
  f.expect("reopened", [], north); f.expect("reopened", [], south);
  expect(f.list()).toEqual(expect.arrayContaining([scope(), scope(north)]));
  f.answer(); f.expect("reopened", [], north);
});

it("row 19 groups independent texts for the same value on one stream", () => {
  for (const code of [30, "none-holds"]) {
    const f = fixture(); f.answer(scope(), code); f.replace(f.guide, f.notice, claim("log", 45, north));
    f.expect("reopened", [], north); f.expect("decided", code === 30 ? [30] : [], south);
    const question = f.question(scope(north));
    expect(question.stream).toEqual(f.question(scope()).stream);
    expect(question.citations).toHaveLength(3);
  }
});

it("row 20 detects a new edition with the same or a different value", () => {
  for (const initial of [30, "none-holds"]) for (const value of [45, 50]) {
    const f = fixture(); f.answer(scope(), initial);
    f.replace(f.guide, { ...f.notice, replacedFrom: july }, { ...claim("new notice", value, root, july), edition: "v2" });
    f.expect("decided", initial === 30 ? [30] : []); f.expect("reopened", [], root, july);
  }
});

it("row 21 preserves the new common value after none holds for the earlier pair", () => {
  for (const initial of [30, "none-holds"]) {
    const f = fixture(); f.answer(scope(), initial);
    f.replace({ ...f.guide, replacedFrom: july }, { ...f.notice, replacedFrom: july }, claim("edition", 60, root, july));
    f.expect("decided", initial === 30 ? [30] : []); f.expect("reopened", [], root, july);
    f.answer(scope(root, july), "none-holds"); f.expect("decided", [60], root, july);
  }
});

it("row 22 omits conflicts without any live claim", () => {
  const f = fixture(); f.answer(); f.replace(); f.expect("none", []); expect(f.list()).toEqual([]);
});

it("row 23 reopens both-hold when definitions become qualified", () => {
  const f = fixture(); f.answer(scope(), "both-hold/definition");
  f.replace(claim("guide", 30, root, start, null, { vessel: "small" }),
    claim("notice", 45, root, start, null, { vessel: "large" }));
  f.expect("reopened", [], root, start, { vessel: "small" }); f.answer(scope(), "both-hold/definition");
  f.expect("decided", [30], root, start, { vessel: "small" }); f.expect("decided", [45], root, start, { vessel: "large" });
});

it("row 24 retains the act across a comparison change including equal values", () => {
  for (const code of ["8.20", "none-holds"]) {
    const f = fixture(); f.replace(claim("guide", "8.20"), claim("notice", "8.2"));
    f.answer(scope(), code, ["8.20", "8.2"]); f.profile.claim_kinds.duration!.compare = "decimal"; f.expect("reopened", []);
    expect(f.question(scope(), ["8.2", "8.2"]).answers).toHaveLength(2);
    f.answer(scope(), "8.2", ["8.2", "8.2"]); f.expect("decided", ["8.2"]);
  }
  const f = fixture(); f.answer(); f.profile.claim_kinds.duration!.between_references = "narrowest"; f.expect("reopened", []);
});

it("row 25 ignores incomplete claims and an added contributing rank", () => {
  const f = fixture(); f.answer(); f.replace(f.guide, f.notice, { ...claim("draft", 60), incomplete: ["period"] });
  f.configure([grant("g", "guide")]); f.rank("g", "contributing"); f.expect("decided", [30]);
  expect(f.read().incomplete).toHaveLength(1);
});

it("row 26 restores the answer when the inputs are restored", () => {
  const f = fixture(); f.answer(); f.replace(f.notice); f.expect("reopened", []); f.replace(f.guide, f.notice); f.expect("decided", [30]);
});

it("row 27 keeps the newer local decision reopened after its reference ends", () => {
  const f = fixture(); f.answer();
  f.configure([grant("n", "notice", north, july), grant("n2", "notice", north, september, undefined, "n")]);
  f.rank("n"); f.answer(scope(north, july), 45); f.rank("n2", "contributing");
  f.expect("decided", [30], north); f.expect("decided", [45], north, july); f.expect("reopened", [], north, september);
});

it("row 28 reopens at the remaining ancestor when an answered area is removed", () => {
  for (const reverse of [false, true]) {
    const f = fixture();
    const acts = [() => f.answer(), () => f.answer(scope(north), 45)];
    for (const act of reverse ? acts.reverse() : acts) act();
    f.configure([], areaRows.filter(area => area.id !== north && area.id !== quay));
    f.expect("reopened", []); f.expect("decided", [30], south); f.answer(); f.expect("decided", [30]);
  }
});

it("row 29 lists sibling conflicts on a shared stream", () => {
  const f = fixture(); f.configure([grant("g", "guide"), grant("n", "notice", north), grant("s", "notice", south)]);
  for (const id of ["g", "n", "s"]) f.rank(id);
  f.expect("settled-by-rule", [30]); f.expect("awaiting-decision", [], north); f.expect("awaiting-decision", [], south);
  expect(f.list()).toEqual([scope(north), scope(south)]);
});

it("row 30 keeps the other sibling open after an answer", () => {
  const f = fixture(); f.configure([grant("g", "guide"), grant("n", "notice", north), grant("s", "notice", south)]);
  for (const id of ["g", "n", "s"]) f.rank(id);
  f.answer(scope(north), 45); f.expect("decided", [45], north); f.expect("settled-by-rule", [30]);
  expect(f.list()).toEqual([scope(south)]);
});

it("row 31 leaves equally narrow grants for a person", () => {
  const f = fixture(); f.profile.claim_kinds.duration!.between_references = "narrowest";
  f.configure([grant("g", "guide"), grant("gn", "guide", north), grant("nn", "notice", north)]);
  for (const id of ["g", "gn", "nn"]) f.rank(id);
  f.expect("awaiting-decision", [], north); f.expect("settled-by-rule", [30], south);
});

it("row 32 lists the future interval after a grant ends", () => {
  const f = fixture(); f.configure([grant("g", "guide", root, undefined, "2026-06-30")]); f.rank("g");
  f.expect("settled-by-rule", [30]); f.expect("awaiting-decision", [], root, july);
  expect(f.list()).toEqual([scope(root, july)]); f.answer(scope(root, july)); expect(f.list()).toEqual([]);
});

it("row 33 keeps past intervals with an open lower bound", () => {
  const f = fixture(); f.replace(claim("guide", 30, root, null, "2025-06-30"), claim("notice", 45, root, null, "2025-12-31"));
  f.expect("none", []); f.expect("awaiting-decision", [], root, "2025-01-01");
  expect(f.list()).toEqual([scope(root, null, "2025-06-30")]);
});

it("row 34 lists only the withdrawn overlap in a past period", () => {
  const f = fixture(); f.replace(claim("guide", 30, root, "2025-02-01", "2025-02-28"), claim("notice", 45, root, "2025-01-01", "2025-12-31"));
  const february = scope(root, "2025-02-01", "2025-02-28"); f.answer(february);
  f.replace(claim("notice", 45, root, "2025-01-01", "2025-12-31"));
  f.expect("reopened", [], root, "2025-02-28"); f.expect("uncontested", [45], root, "2025-03-01");
  expect(f.list()).toEqual([february]);
});

it("row 35 lists a child conflict after excluding just its reference claim", () => {
  const f = fixture(); f.replace(f.guide, f.notice, claim("log", 30));
  f.configure([grant("g", "guide"), grant("gn", "guide", north)]); f.rank("g"); f.rank("gn", "excluded");
  f.expect("settled-by-rule", [30]); f.expect("awaiting-decision", [], north); expect(f.list()).toEqual([scope(north)]);
});

it("row 36 rejects a narrower act whatever value it names", () => {
  const f = fixture(); f.answer();
  for (const value of [30, 45]) {
    expect(() => f.answer(scope(north), value, [30, 45], "north lead")).toThrow("narrower-right");
    expect(() => f.refuse(scope(north), value, "north lead")).toThrow("narrower-right");
  }
  f.configure([grant("n", "notice", north, july)]); f.rank("n");
  const newer = scope(north, july);
  expect(() => f.answer(newer, 45, [30, 45], "north lead")).toThrow("narrower-right");
  expect(() => f.refuse(newer, 30, "north lead")).toThrow("narrower-right");
  expect(f.read(north, july).conflicts[0]?.answer).toMatchObject({ deciders: ["editor"] });
});

it("row 37 reopens the covered part for an uncovered imported act", () => {
  const f = fixture(); f.answer(); f.answer(scope(north), 45);
  const records = f.journal.read().records;
  const imported = records.map((record, index) => index === records.length - 1 && record.kind === "act"
    ? { ...record, frame: { ...record.frame, functions: [] } } : record);
  expect(f.read(north, start, {}, imported)).toMatchObject({ state: "reopened", conflicts: [{ answer: { because: "without-right" } }] });
  expect(f.read(south, start, {}, imported)).toMatchObject({ state: "decided", values: [30] });
  const unknown = imported.map((record, index) => index === imported.length - 1 && record.kind === "act"
    ? { ...record, frame: { ...record.frame, question: undefined } } : record);
  expect(f.read(south, start, {}, unknown)).toMatchObject({ state: "reopened", values: [] });
});

it("row 38 reports the line of a conflict question without a scope", () => {
  const f = fixture(); const { scope: omitted, ...question } = f.question(scope());
  expect(omitted).toBeDefined();
  const body = { revision: 1, prior: null, requestId: "invalid", commandDigest: "test",
    records: [{ kind: "question", question: question as ReturnType<typeof buildFactQuestion>, deciders: [], date: start }] as const };
  expect(() => readTransactions(encodeTransactions([{ ...body, digest: digestOfPreimage(body) }]))).toThrow("line 2");
});

it("row 39 checks a new conflict against covering rights across the fact", () => {
  const f = fixture(); f.answer(); f.replace(f.guide, f.notice, claim("log", 60));
  for (const other of [30, 45]) {
    expect(() => f.answer(scope(north), 60, [other, 60], "north lead")).toThrow("narrower-right");
  }
  f.expect("reopened", [], north); f.answer(); f.expect("awaiting-decision", [], north);
});

it("row 40 preserves a refusal ahead of automatic rules until an answer counts", () => {
  const f = fixture(); f.refuse(scope(north), 30); f.configure([grant("g", "guide")]); f.rank("g");
  f.expect("awaiting-decision", [], north); f.expect("settled-by-rule", [30], south);
  f.replace(f.guide); f.expect("awaiting-decision", [], north); f.answer(); f.expect("decided", [30], north);
});

it("row 41 reopens a moved quay and restores it if the move is undone", () => {
  for (const reverse of [false, true]) {
    const f = fixture(); const acts = [() => f.answer(), () => f.answer(scope(north), 45)];
    for (const act of reverse ? acts.reverse() : acts) act();
    f.move(); f.expect("reopened", [], quay); f.expect("decided", [45], north); f.expect("decided", [30], south);
    f.configure(); f.expect("decided", [45], quay); f.move(); f.answer(scope(south)); f.expect("decided", [30], quay);
  }
});

it("row 41 keeps a moved quay reopened when a wider answer cannot replace the south answer", () => {
  const f = fixture();
  f.answer(scope(south), 45);
  f.move();
  f.expect("reopened", [], quay);
  expect(f.list()).toEqual([scope(), scope(quay)]);
  f.answer();
  f.expect("decided", [30]);
  f.expect("decided", [45], south);
  f.expect("reopened", [], quay);
  expect(f.list()).toEqual([scope(quay)]);
  f.answer(scope(quay), 45);
  f.expect("decided", [45], quay);
});

it("row 42 reopens the refused answer and retains the refusing right", () => {
  const f = fixture(); f.answer(); f.refuse(scope(north), 30); f.expect("reopened", [], north); f.expect("decided", [30], south);
  expect(() => f.answer(scope(north), 45, [30, 45], "north lead")).toThrow("narrower-right");

  const whole = fixture();
  const original = whole.question(scope());
  const code = "prevails/" + digestOfPreimage(30);
  whole.submit(original, code);
  whole.submit(original, code, "editor", { kind: "reject", judged: 1, reason: "contradicted" });
  whole.expect("reopened", [], north);
  whole.expect("reopened", [], south);
});

it("row 43 accepts a person-made cycle without projecting a value", () => {
  const f = fixture(); f.replace(f.guide, f.notice, claim("log", 60));
  f.answer(scope(), 30, [30, 45]); f.answer(scope(), 45, [45, 60]); f.answer(scope(), 60, [30, 60]);
  f.expect("decided", []); expect(f.list()).toEqual([]);
});

it("row 44 checks a wider act against a smaller area on another conflict", () => {
  const f = fixture(); f.replace(f.guide, f.notice, claim("log", 60)); f.answer(scope(quay));
  expect(() => f.answer(scope(north), 60, [30, 60], "north lead")).toThrow("narrower-right");
  f.answer(scope(north), 45, [30, 45], "north lead");
  expect(f.read(quay).conflicts.find(pair => pair.question.stream.subjectRef === f.question(scope()).stream.subjectRef)?.answer)
    .toMatchObject({ state: "decided", scope: scope(quay) });
});

it("row 45 keeps reopening visible even when other answers defeat both values", () => {
  const f = fixture(); f.answer(); f.replace(f.guide, f.notice, claim("log", 60));
  f.answer(scope(), 60, [30, 60]); f.answer(scope(), 60, [45, 60]);
  f.expect("reopened", []); expect(f.list()).toEqual([scope()]);
  f.answer(); f.expect("decided", [60]);
});

it("row 46 neither reading permits a narrower replacement at a moved quay", () => {
  for (const area of [north, south]) {
    const f = fixture();
    f.configure([grant("g", "guide")]); f.rank("g"); f.answer(scope(area), 45);
    f.configure([grant("g", "guide")], areaRows.map(row => row.id === quay ? { ...row, parent: south } : row));
    f.expect("reopened", [], quay); f.expect("decided", [45], area); f.expect("settled-by-rule", [30]);
    for (const where of [scope(quay), scope(south)]) {
      expect(() => f.answer(where, 30, [30, 45], "south lead")).toThrow("narrower-right");
      expect(() => f.refuse(where, 45, "south lead")).toThrow("narrower-right");
    }
  }
});

it("row 47 removal preserves the original right at the surviving ancestor", () => {
  const f = fixture();
  f.configure([grant("g", "guide")]); f.rank("g"); f.answer(scope(north), 45);
  f.configure([grant("g", "guide")], areaRows.filter(area => area.id !== north && area.id !== quay));
  f.expect("reopened", []); f.expect("settled-by-rule", [30], south);
  expect(f.list()).toContainEqual(scope());
});

it("row 48 preserves an outstanding refusal through a move or a removal", () => {
  for (const removed of [false, true]) {
    const f = fixture();
    f.configure([grant("g", "guide")]); f.refuse(scope(north), 30); f.rank("g");
    f.configure([grant("g", "guide")], removed ? areaRows.filter(area => area.id !== north && area.id !== quay)
      : areaRows.map(area => area.id === quay ? { ...area, parent: south } : area));
    const waiting = removed ? root : quay;
    f.expect("awaiting-decision", [], waiting);
    expect(f.read(waiting).conflicts[0]?.answer).toMatchObject({ because: "refused" });
    f.expect("settled-by-rule", [30], south);
  }
});

it("row 49 reopens the replacement area and its descendants", () => {
  const f = fixture(); f.answer(); f.answer(scope(north), 45);
  f.configure([], [...areaRows.map(area => area.id === north ? { id: "new-north", parent: root }
    : area.parent === north ? { ...area, parent: "new-north" } : area), { id: "west", parent: south }]);
  for (const area of [root, "new-north", quay]) f.expect("reopened", [], area);
  f.expect("decided", [30], south);
  f.expect("decided", [30], "west");
  expect(f.list()).toEqual([scope()]);
  f.answer(); f.expect("decided", [30], quay);
});

it("row 50 checks each act only against earlier acts across conflicts", () => {
  const f = fixture(); f.replace(f.guide, f.notice, claim("log", 60));
  f.answer(scope(north), 60, [30, 60], "north lead");
  f.answer(scope(north), 60, [45, 60], "north lead");
  f.answer();
  f.expect("decided", [60], north); f.expect("awaiting-decision", [], south);
  for (const other of [30, 45]) {
    expect(() => f.answer(scope(north), 60, [other, 60], "north lead")).toThrow("narrower-right");
  }
});

it("only a person gives another value after inputs change individually or together", () => {
  for (const code of [30, "none-holds", "both-hold/definition"]) for (const mask of [1, 2, 3]) {
    const f = fixture(); f.answer(scope(), code);
    const before = f.read(north).values;
    f.replace(f.guide, f.notice, ...(mask & 1 ? [claim("later", 60, north, july)] : []));
    if (mask & 2) { f.configure([grant("g", "notice", north, july)]); f.rank("g"); }
    for (const { id } of areaRows) for (const day of [start, july, end]) {
      expect(f.read(id, day).values.every(value => before.includes(value))).toBe(true);
    }
  }
});

it("the work list can be drained across areas and periods", () => {
  const f = fixture(); f.answer(); f.answer(scope(north), 45);
  f.replace(f.guide, f.notice, claim("log", 60, root, july));
  for (let remaining = 12; remaining > 0; remaining--) {
    const question = factWorkList(fact, f.context())[0];
    if (!question) break;
    const where = question.scope!;
    const date = where.period.from ?? "0000-01-01";
    expect(["reopened", "awaiting-decision"]).toContain(f.read(where.area, date, where.qualifiers).state);
    const pair = question.evidence as { sides: [{ value: number }, { value: number }] };
    f.submit(question, "prevails/" + digestOfPreimage(Math.min(...pair.sides.map(side => side.value))));
  }
  expect(f.list()).toEqual([]);
  for (const { id } of areaRows) for (const day of [start, july, end]) expect(f.read(id, day).state).toBe("decided");
});

it("a narrower right changes no wider answer including when imported", () => {
  const f = fixture(); f.answer(); f.replace(f.guide, f.notice, claim("log", 60, north));
  expect(() => f.answer(scope(north), 60, [30, 60], "north lead")).toThrow("narrower-right");
  const act = f.answer(scope(north), 60, [30, 60]).records[0];
  if (act?.kind !== "act") throw new Error("Expected an act");
  const records = f.journal.read().records.map(record => record.kind === "act" && record.frame.entry.requestId === act.frame.entry.requestId
    ? { ...record, frame: { ...record.frame, functions: ["north lead"] } } : record);
  expect(f.read(north, start, {}, records)).toMatchObject({ state: "reopened", values: [] });
});
