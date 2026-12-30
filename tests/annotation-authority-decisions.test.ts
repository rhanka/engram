import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { checkAuthorityAct, readAuthorityAnswer, type AuthorityFrame } from "../src/annotation-authority/decisions.js";
import { makeQuestion, questionDigest } from "../src/annotation-authority/questions.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import { PROFILE_PIN, TEMPLATE_REF } from "../src/annotation-trust/profile.js";
import type { Entry, RequestId } from "../src/annotation-trust/types.js";
import { answerVocabulary } from "../src/annotation-authority/profile.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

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
