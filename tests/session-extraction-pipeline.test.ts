import { expect, it } from "vitest";
import { projectTrackReview } from "../src/extraction-batch.js";
import { EXTRACTION_SEMANTICS_VERSION } from "../src/extraction-batch.js";

it("pins the extraction semantics version", () => {
  expect(EXTRACTION_SEMANTICS_VERSION).toBe("engram-extraction-semantics/1");
});

const invalidVerdict = {
  ok: false,
  error: {
    code: "INVALID_SCHEMA",
    operation: "capture",
    message: "Invalid Track control verdict.",
    retryable: false,
  },
};

it("a project candidate never enters accepted_current without a Track control verdict", () => {
  const dispositions = ["stays-proposed", "accepted", "refused"];
  const states = [
    ["proposed", "pending"],
    ["recorded-bounded-type", "accepted_current"],
    ["promotion-draft-awaiting-third-party", "pending"],
    ["approved", "accepted_current"],
    ["rejected", "rejected"],
  ];
  const combinations = [
    [null, [0, -1, -1]],
    ["allow", [-1, 1, -1]],
    ["flag-for-borne-review", [2, 3, -1]],
    ["block", [-1, -1, 4]],
  ] as const;
  for (const [verdict, indices] of combinations) {
    for (const [i, proposalDisposition] of dispositions.entries()) {
      const expected = states[indices[i]!];
      const record = {
        verdictAuthority: "track",
        verdict,
        proposalDisposition,
      };
      expect(projectTrackReview(record)).toStrictEqual(
        expected
          ? {
              ok: true,
              value: {
                reviewStatus: expected[0],
                substrateState: expected[1],
              },
            }
          : invalidVerdict,
      );
      expect(
        projectTrackReview({
          ...record,
          verdictAuthority: "engram",
        }),
      ).toStrictEqual(invalidVerdict);
    }
  }
});

it("rejects missing, undefined and unknown verdicts, surplus fields and unreadable objects", () => {
  const base = {
    verdictAuthority: "track",
    proposalDisposition: "stays-proposed",
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const value of [
    base,
    {
      ...base,
      verdict: undefined,
    },
    {
      ...base,
      verdict: "unknown",
    },
    {
      ...base,
      verdict: null,
      state: "accepted_current",
    },
    revoked.proxy,
    {
      ...base,
      get verdict() {
        throw new Error("unreadable");
      },
    },
  ]) {
    expect(projectTrackReview(value)).toStrictEqual(invalidVerdict);
  }
  const reads: PropertyKey[] = [];
  const control = new Proxy(
    {
      ...base,
      verdict: null,
    },
    {
      getOwnPropertyDescriptor(target, key) {
        reads.push(key);
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );
  expect(projectTrackReview(control)).toStrictEqual({
    ok: true,
    value: {
      reviewStatus: "proposed",
      substrateState: "pending",
    },
  });
  expect(reads).toStrictEqual(["verdictAuthority", "proposalDisposition", "verdict"]);
});

const instant = "2025-01-15T12:00:00.000Z";
const scope = {
  tenantId: "tenant",
  workspaceId: "workspace",
};
const session = {
  ...scope,
  derivedWorktreeId: "wt:" + "1".repeat(64),
  sessionPseudoId: "sess_pseudo:123",
};
const template = {
  metamodel_version: "engram.metamodel/v1",
  lineage: "track",
  id: "work",
  version: "1.0.0",
  node_types: {
    item: {
      definition: "Work item",
      attributes: {
        title: {
          kind: "string",
          required: true,
        },
        details: {
          kind: "record",
          attributes: { done: { kind: "boolean" } },
        },
      },
    },
  },
  relation_types: {
    follows: {
      source_types: ["item"],
      target_types: ["item"],
    },
  },
} as const;
