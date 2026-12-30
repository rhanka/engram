import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { checkAuthorityAct, readAuthorityAnswer, type AuthorityFrame } from "../src/annotation-authority/decisions.js";
import { makeQuestion, questionDigest } from "../src/annotation-authority/questions.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import { PROFILE_PIN, TEMPLATE_REF } from "../src/annotation-trust/profile.js";
import type { Entry, RequestId } from "../src/annotation-trust/types.js";
import { answerVocabulary } from "../src/annotation-authority/profile.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { questionProposal } from "../src/annotation-authority/proposals.js";

const question = makeQuestion({ kind: "identity", scopeRef: "project", key: ["A", "B"],
  about: "Person", area: "harbour", answers: ["same", "distinct"], inputs: ["Person", "Person"] });
const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {});

function act(revision: number, code: string, functions: string[], current = question): AuthorityFrame {
  const digest = digestOfPreimage(null);
  const body = {
    stream: current.stream, template: TEMPLATE_REF, profile: PROFILE_PIN, pinsDigest: digest,
    resultDigest: digest, revision, expectedRevision: revision - 1, replacesHuman: revision === 1 ? null : revision - 1,
    requestId: randomUUID() as RequestId, commandDigest: digest, recordedAt: "2026-06-01T12:00:00Z",
    recorderRef: "file", policyRef: `root@${snapshot.digest}`, authorityReceiptRef: "self",
    subjectVersion: current.subjectVersion,
    actor: { kind: "human", actorRef: "person", receiptRef: "self", channel: "ui-select" },
    exposure: { proposal: "not-shown" }, action: { kind: "assert", value: { kind: "class", vocabulary: answerVocabulary(), code } },
    evidence: { citations: [], evidenceRefs: [], sourceRows: [{ sourceRef: "question", sourceDigest: questionDigest(current) }] },
  } as const;
  const entry = { ...body, contentDigest: digestOfPreimage(body) } as Entry;
  return { entry, question: current, snapshot, functions };
}

it("refuses unknown codes and writers without a right", () => {
  expect(checkAuthorityAct(act(1, "maybe", ["editor"]), [])).toBe("unknown-answer");
  expect(checkAuthorityAct(act(1, "same", []), [])).toBe("without-right");
});

it("withholds an imported uncovered act and lets an authorized assertion repair it", () => {
  const first = act(1, "distinct", ["editor"]);
  const second = act(2, "same", []);
  const third = act(3, "distinct", ["editor"]);
  const read = (frames: AuthorityFrame[]) => readAuthorityAnswer(question, frames, snapshot, "2026-06-01");
  expect(read([first, second])).toMatchObject({ state: "reopened", previous: "distinct", act: 2, because: "without-right" });
  expect(read([first, second, third])).toMatchObject({ state: "decided", code: "distinct", decision: 3 });
});

it("reopens a covered decision when its answer inputs change", () => {
  const changed = makeQuestion({ kind: "identity", scopeRef: "project", key: ["A", "B"],
    about: "Person", area: "harbour", answers: ["same", "distinct"], inputs: ["Person", "Organization"] });
  expect(readAuthorityAnswer(changed, [act(1, "distinct", ["editor"])], snapshot, "2026-06-01"))
    .toMatchObject({ state: "reopened", because: "inputs-changed", previous: "distinct" });
});

it("reads all six human head states and repairs uncovered heads with a covered assertion", () => {
  const proposed = { ...question, evidence: { proposal: { code: "same", model: "example" } } };
  const proposal = questionProposal(proposed, [])!;
  const { contentDigest: _, ...refusalBody } = act(2, "same", ["editor"], proposed).entry;
  const body = { ...refusalBody, replacesHuman: null, exposure: { proposal: "shown", shown: [1] },
    action: { kind: "reject", judged: 1, reason: "contradicted" } } as const;
  const refusal = { entry: { ...body, contentDigest: digestOfPreimage(body) } as Entry,
    question: proposed, snapshot, functions: ["editor"] };
  const covered = act(1, "distinct", ["editor"]);
  const changed = { ...question, subjectVersion: digestOfPreimage("changed") };
  const read = (frames: AuthorityFrame[], current = question) =>
    readAuthorityAnswer(current, frames, snapshot, "2026-06-01");
  expect(read([covered])).toMatchObject({ state: "decided", code: "distinct" });
  expect(read([covered], changed)).toMatchObject({ state: "reopened", because: "inputs-changed" });
  expect(read([proposal, refusal])).toMatchObject({ state: "awaiting-decision", because: "refused", act: 2 });
  expect(read([covered, act(2, "same", [])])).toMatchObject({ state: "reopened", because: "without-right", act: 2 });
  expect(read([proposal, refusal, act(3, "distinct", [])]))
    .toMatchObject({ state: "awaiting-decision", because: "refused", act: 3 });
  expect(read([act(1, "distinct", [])])).toMatchObject({ state: "awaiting-decision", because: "without-right", act: 1 });
  expect(read([proposal, refusal, act(3, "distinct", []), act(4, "same", ["editor"])]))
    .toMatchObject({ state: "decided", code: "same", decision: 4 });
  expect(read([act(1, "distinct", []), act(2, "same", ["editor"])]))
    .toMatchObject({ state: "decided", code: "same", decision: 2 });
});

it("replays the cited covering right and refuses a replacement under a narrower right", () => {
  const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {
    areas: [{ id: "north", parent: "harbour" }],
    rights: [{ id: "local", function: "local editor", area: "north", questions: "identity", about: "Person" }],
  });
  const localQuestion = { ...question, area: "north" };
  const withRight = (revision: number, right: string) => {
    const frame = act(revision, "same", right === "root" ? ["editor", "local editor"] : ["local editor"], localQuestion);
    const { contentDigest: _, ...entry } = frame.entry;
    const body = { ...entry, policyRef: `${right}@${snapshot.digest}` };
    return { ...frame, snapshot, entry: { ...body, contentDigest: digestOfPreimage(body) } };
  };
  const broad = withRight(1, "root");
  expect(checkAuthorityAct(broad, [])).toBeNull();
  expect(checkAuthorityAct(withRight(2, "local"), [broad])).toBe("narrower-right");
});
