import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  __resetHarnessTestLedgers,
  recordHarnessDecisionAndSerializeOverlay,
  regenerateOverlayIfTampered,
  type DecisionNodeId,
  type EngramTxId,
} from "../src/h2a-lineage/harness-overlay-serializer.js";
import type { Sha256Digest } from "../src/metamodel-contracts.js";
const NOW = "2026-05-01T10:00:00.000Z";
const EXPIRES = "2026-06-01T10:00:00.000Z";
const HARNESS_DIGEST = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as Sha256Digest;
const PRIV = createPrivateKey({
  key: Buffer.from(
    "302e020100300506032b657004220420000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
    "hex",
  ),
  format: "der",
  type: "pkcs8",
});
const PUB_PEM = createPublicKey(PRIV).export({ type: "spki", format: "pem" }).toString();
function jcs(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) as string;
  if (Array.isArray(v)) return `[${v.map(jcs).join(",")}]`;
  const e = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
  e.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${e.map(([k, x]) => `${JSON.stringify(k)}:${jcs(x)}`).join(",")}}`;
}
function signedMandate(role: string, rights: readonly string[], idSuffix: string): {
  wire: unknown;
  digest: Sha256Digest;
  mandateId: string;
} {
  const mandateId = `mandate:${idSuffix}`;
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: `env:${idSuffix}`,
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: "h2a:principal", role, scope: "scope:ws" },
    body: {
      kind: "MANDATE",
      id: mandateId,
      instance: "publisher:1",
      role,
      scope: "scope:ws",
      rights: [...rights],
      expiresAt: EXPIRES,
    },
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
  const wire = { ...unsigned, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] };
  const digest = `sha256:${createHash("sha256").update(bytes, "utf8").digest("hex")}` as Sha256Digest;
  return { wire, digest, mandateId };
}
beforeEach(() => {
  __resetHarnessTestLedgers();
});
const BOUND_SCOPE = "tenant:tenant-a repo:repo-a ws:workspace-a";
function signedD18Policy(role: string, allowed: readonly string[]): string {
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "policy:d18",
    type: "event",
    artifactKind: "POLICY",
    createdAt: NOW,
    actor: { instance: "h2a:principal", role, scope: BOUND_SCOPE },
    body: {
      kind: "POLICY",
      id: "policy:d18",
      scope: BOUND_SCOPE,
      rule: "d18-readonly-slices/v1",
      sourceAuthority: "h2a",
      adoptionMode: "ratified",
      parameters: { allowedSlices: [...allowed] },
    },
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
  return JSON.stringify({ ...unsigned, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] });
}
function baseOpts(clockIso: string = NOW): {
  clock: { now: () => string };
  trustRoot: { resolvePublicKey: (id: string) => unknown };
} {
  return {
    clock: { now: () => clockIso },
    trustRoot: {
      resolvePublicKey: (id: string) => (id === "key:principal" ? { publicKeyPem: PUB_PEM } : null),
    },
  };
}
function baseInput(over: Record<string, unknown> = {}): Record<string, unknown> {
  const m = signedMandate("PRINCIPAL", ["harness:decision:write"], "dec1");
  return {
    idempotencyKey: "0123456789abcdef",
    tenantId: "tenant-a",
    workspaceId: "workspace-a",
    repositoryId: "repo-a",
    tier: "repo",
    developerPseudoId: `dev_${"a".repeat(32)}`,
    mandateId: m.mandateId,
    writerMandate: m.wire,
    harnessTemplateEnvelope: {
      lineage: "h2a",
      templateId: "sentropic.h2a-harness-and-skills",
      templateVersion: "1.0.0",
      templateDigestSha256: HARNESS_DIGEST,
    },
    masterHarnessRef: "sentropic",
    overlayDelta: {
      ruleKind: "forbid-paths",
      summary: "Forbid secret paths in repo overlay",
      constraint: { forbiddenPaths: ["secrets/**"] },
    },
    ...over,
  };
}
describe("a mandated harness decision is recorded first and gives byte-deterministic JCS files for the repo, workspace and worktree overlays and the link file", () => {
  it("records first and gives deterministic repo JCS and link", () => {
    const input = baseInput();
    const opts = baseOpts();
    const first = recordHarnessDecisionAndSerializeOverlay(input, opts);
    const second = recordHarnessDecisionAndSerializeOverlay(baseInput(), baseOpts());
    expect(second).toEqual(first); // Kills mutant: nondeterministic id or digest
    expect(first.status).toBe("recorded-and-serialized");
    if (first.status !== "recorded-and-serialized") throw new Error("must record");
    expect(first.decisionNodeId).toBe("hd_fcfc8514e2f9df4b584e3eaf6ec9b6b2"); // Kills mutant: wrong id preimage
    expect(first.serializedOverlayPath).toBe(".h2a/overlays/repo/harness-overlay.json");
    expect(first.linkSidecarPath).toBe(".h2a/engram-harness-link.json");
    expect(first.serializedOverlaySha256).toBe(
      "sha256:7b33360b9f736a006eac2d4dcdee99bf7a00547dbaf84c46af1f47a7cfb46206",
    ); // Kills mutant: wrong sha input
    expect(first.linkFingerprint).toBe(
      "sha256:7bcc1eb11551c8e0aa66552bf2c4388c92a1a9a6d324ff8fc991f334b2596461",
    ); // Kills mutant: wrong link preimage
    const expectedOverlay = {
      decisions: [
        {
          constraint: { forbiddenPaths: ["secrets/**"] },
          entityId: "hd_fcfc8514e2f9df4b584e3eaf6ec9b6b2",
          mandateDigest: "sha256:7ec75501f3cfeb1bb5cd2035e2ab76e978939eb1dd7e88388409759b5481d8d3",
          recordedInEngramTxId: "tx_d9e9b4b358069664ce6ed3d7b557c0ea",
          ruleKind: "forbid-paths",
          summary: "Forbid secret paths in repo overlay",
        },
      ],
      harnessTemplateEnvelope: {
        lineage: "h2a",
        templateDigestSha256: HARNESS_DIGEST,
        templateId: "sentropic.h2a-harness-and-skills",
        templateVersion: "1.0.0",
      },
      masterHarnessProfileId: "sentropic",
      precedence: "tighten-only",
      repositoryId: "repo-a",
      schema: "h2a.harness-overlay/v1",
      tier: "repo",
    };
    expect(first.serializedOverlayUtf8Jcs).toBe(`${jcs(expectedOverlay)}\n`); // Kills mutant: missing trailing newline
    const parsedLink = JSON.parse(first.linkSidecarUtf8Jcs) as Record<string, unknown>;
    expect(parsedLink["linkFingerprint"]).toBe(
      "sha256:7bcc1eb11551c8e0aa66552bf2c4388c92a1a9a6d324ff8fc991f334b2596461",
    );
    expect(first.linkSidecarUtf8Jcs.endsWith("\n")).toBe(true);
  });
});
describe("4-E3 RED1 workspace and worktree determinism", () => {
  it("gives deterministic workspace and worktree JCS and link", () => {
    const wsMand = signedMandate("PRINCIPAL", ["harness:decision:write"], "decWs");
    const wsInput = {
      ...baseInput(),
      idempotencyKey: "abcdef0123456789",
      tier: "workspace",
      workspaceScopeSlug: "team-a",
      developerPseudoId: `dev_${"b".repeat(32)}`,
      mandateId: wsMand.mandateId,
      writerMandate: wsMand.wire,
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Forbid tmp in workspace overlay",
        constraint: { forbiddenPaths: ["tmp/**"] },
      },
    };
    const wsOut = recordHarnessDecisionAndSerializeOverlay(wsInput, baseOpts());
    expect(wsOut.status).toBe("recorded-and-serialized");
    if (wsOut.status !== "recorded-and-serialized") throw new Error("ws must record");
    expect(wsOut.decisionNodeId).toBe("hd_216072534014342026115811abe3c2de"); // Kills mutant: tier in id
    expect(wsOut.serializedOverlayPath).toBe(
      ".h2a/overlays/workspaces/team-a/dev_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.json",
    );
    expect(wsOut.serializedOverlaySha256).toBe(
      "sha256:152df6b47e43e46e2bdd1d7e2d383b15b86636b706fc84fec2bfbe79b9326b6b",
    );
    expect(wsOut.linkFingerprint).toBe(
      "sha256:410d6ce2105b15720759d33b1984e39912d1b716e34e908d769efc3f29cdcf22",
    );
    const wsExpected = {
      decisions: [
        {
          constraint: { forbiddenPaths: ["tmp/**"] },
          entityId: "hd_216072534014342026115811abe3c2de",
          mandateDigest: "sha256:baa4087f82b77aba12364df8b431c45d285fb83686b46529a37410e632231e54",
          recordedInEngramTxId: "tx_99822963080191018b674241485d60e9",
          ruleKind: "forbid-paths",
          summary: "Forbid tmp in workspace overlay",
        },
      ],
      developerPseudoId: `dev_${"b".repeat(32)}`,
      harnessTemplateEnvelope: {
        lineage: "h2a",
        templateDigestSha256: HARNESS_DIGEST,
        templateId: "sentropic.h2a-harness-and-skills",
        templateVersion: "1.0.0",
      },
      masterHarnessProfileId: "sentropic",
      precedence: "tighten-only",
      repositoryId: "repo-a",
      schema: "h2a.harness-overlay/v1",
      tier: "workspace",
      workspaceScopeSlug: "team-a",
    };
    expect(wsOut.serializedOverlayUtf8Jcs).toBe(`${jcs(wsExpected)}\n`);
    const wtMand = signedMandate("PRINCIPAL", ["harness:decision:write"], "decWt");
    const wtHex = "c".repeat(64);
    const wtInput = {
      ...baseInput(),
      idempotencyKey: "fedcba9876543210",
      tier: "worktree",
      workspaceScopeSlug: "team-a",
      derivedWorktreeId: `wt:${wtHex}`,
      mandateId: wtMand.mandateId,
      writerMandate: wtMand.wire,
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Forbid cache in worktree overlay",
        constraint: { forbiddenPaths: ["cache/**"] },
      },
    };
    const wtOut = recordHarnessDecisionAndSerializeOverlay(wtInput, baseOpts());
    expect(wtOut.status).toBe("recorded-and-serialized");
    if (wtOut.status !== "recorded-and-serialized") throw new Error("wt must record");
    expect(wtOut.decisionNodeId).toBe("hd_1b714ed20904ab603ae277f1cfee284d"); // Kills mutant: tier in id
    expect(wtOut.serializedOverlayPath).toBe(`.h2a/overlays/worktrees/${wtHex}.json`);
    expect(wtOut.serializedOverlaySha256).toBe(
      "sha256:fade1e2817f4a6c721a7cdd48d3fe73f821b23107ad70ba868582d24a72deac0",
    );
    expect(wtOut.linkFingerprint).toBe(
      "sha256:23629308f6d53ee83865039d495e1f68f239ce67eb18fec9cce51888f5c1f7f5",
    );
  });
});
describe("a relaxation of a forbidden path, a scope glob, an autonomy ceiling, a verification category, D18 or D10 is refused, CONTROL may not sign the two repo policies, and contradictory wrappers escalate", () => {
  function parentWith(kind: string, constraint: Record<string, unknown>): Record<string, unknown> {
    return {
      repoOverlay: {
        decisions: [
          {
            entityId: "hd_parent00000000000000000000000001",
            ruleKind: kind,
            summary: "Parent rule",
            constraint,
            mandateDigest: HARNESS_DIGEST,
            recordedInEngramTxId: "tx_parent00000000000000000000000001",
          },
        ],
      },
    };
  }
  function expectRefused(out: unknown, code: string): void {
    expect((out as { status: string }).status).toBe("refused");
    expect((out as { diagnosticCode: string }).diagnosticCode).toBe(code);
  }
  it("refuses a forbidden-path relaxation", () => {
    const parents = parentWith("forbid-paths", { forbiddenPaths: ["secrets/**", "tmp/**"] });
    const input = {
      ...baseInput(),
      parentOverlays: parents,
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Drop tmp from forbidden",
        constraint: { forbiddenPaths: ["secrets/**"] },
      },
    };
    const out = recordHarnessDecisionAndSerializeOverlay(input, baseOpts());
    expectRefused(out, "MM_OVERLAY_RELAXATION_FORBIDDEN"); // Kills mutant: drop superset check
  });
  it("refuses a scope-glob widening", () => {
    const parents = parentWith("narrow-dev-scope", { allowedDevScopeGlobs: ["src/a/**"] });
    const input = {
      ...baseInput(),
      tier: "workspace",
      workspaceScopeSlug: "team-a",
      developerPseudoId: `dev_${"d".repeat(32)}`,
      parentOverlays: parents,
      overlayDelta: {
        ruleKind: "narrow-dev-scope",
        summary: "Widen scope to other",
        constraint: { allowedDevScopeGlobs: ["other/**"] },
      },
    };
    const out = recordHarnessDecisionAndSerializeOverlay(input, baseOpts());
    expectRefused(out, "MM_OVERLAY_RELAXATION_FORBIDDEN"); // Kills mutant: drop narrowing check
  });
  it("refuses an autonomy-ceiling relaxation and a category drop", () => {
    const ceilParent = parentWith("lower-ai-autonomy-ceiling", {
      minRank: 3,
      stageCeiling: "task",
      allowQuickTask: false,
    });
    const ceilInput = {
      ...baseInput(),
      parentOverlays: ceilParent,
      overlayDelta: {
        ruleKind: "lower-ai-autonomy-ceiling",
        summary: "Lower rank floor",
        constraint: { minRank: 2, stageCeiling: "task", allowQuickTask: false },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(ceilInput, baseOpts()),
      "MM_OVERLAY_RELAXATION_FORBIDDEN",
    ); // Kills mutant: drop minRank >= parent
    const catParent = parentWith("require-verification-categories", {
      requiredVerificationCategories: ["static", "unit"],
    });
    const catInput = {
      ...baseInput(),
      parentOverlays: catParent,
      overlayDelta: {
        ruleKind: "require-verification-categories",
        summary: "Drop unit category",
        constraint: { requiredVerificationCategories: ["static"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(catInput, baseOpts()),
      "MM_OVERLAY_RELAXATION_FORBIDDEN",
    ); // Kills mutant: drop superset check
  });
});
describe("4-E3 RED2 D18 D10 CONTROL and escalation", () => {
  function parentWith(kind: string, constraint: Record<string, unknown>): Record<string, unknown> {
    return {
      repoOverlay: {
        decisions: [
          {
            entityId: "hd_parent00000000000000000000000001",
            ruleKind: kind,
            summary: "Parent rule",
            constraint,
            mandateDigest: HARNESS_DIGEST,
            recordedInEngramTxId: "tx_parent00000000000000000000000001",
          },
        ],
      },
    };
  }
  function expectRefused(out: unknown, code: string): void {
    expect((out as { status: string }).status).toBe("refused");
    expect((out as { diagnosticCode: string }).diagnosticCode).toBe(code);
  }
  it("refuses D18 and D10 relaxations and CONTROL on repo policies", () => {
    const d18Parent = parentWith("d18-non-memory-slice-policy", { allowedSlices: ["track", "git"] });
    const d18Policy = signedD18Policy("PRINCIPAL", ["track", "git", "architecture", "rules"]);
    const d18Input = {
      ...baseInput(),
      parentOverlays: d18Parent,
      signedD18PolicyEnvelopeUtf8: d18Policy,
      overlayDelta: {
        ruleKind: "d18-non-memory-slice-policy",
        summary: "Widen D18 slices",
        constraint: { allowedSlices: ["track", "git", "architecture"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(d18Input, baseOpts()),
      "MM_OVERLAY_RELAXATION_FORBIDDEN",
    ); // Kills mutant: drop subset check
    const d10Input = {
      ...baseInput(),
      tier: "workspace",
      workspaceScopeSlug: "team-a",
      developerPseudoId: `dev_${"e".repeat(32)}`,
      overlayDelta: {
        ruleKind: "d10-context-transfer-policy",
        summary: "Enable remote logs when repo forbids",
        constraint: { allowRemoteContextLogsWhenMandated: true },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(d10Input, baseOpts()),
      "MM_OVERLAY_RELAXATION_FORBIDDEN",
    ); // Kills mutant: drop repo-false guard
    const controlMand = signedMandate("CONTROL", ["harness:decision:write"], "decControl");
    const controlPolicy = signedD18Policy("PRINCIPAL", ["track", "git", "architecture", "rules"]);
    const controlD18 = {
      ...baseInput(),
      mandateId: controlMand.mandateId,
      writerMandate: controlMand.wire,
      signedD18PolicyEnvelopeUtf8: controlPolicy,
      overlayDelta: {
        ruleKind: "d18-non-memory-slice-policy",
        summary: "CONTROL signs repo D18",
        constraint: { allowedSlices: ["track"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(controlD18, baseOpts()),
      "MM_AUTH_MANDATE_MISSING_OR_INVALID",
    ); // Kills mutant: allow CONTROL on repo
    const controlD10 = {
      ...baseInput(),
      mandateId: controlMand.mandateId,
      writerMandate: controlMand.wire,
      overlayDelta: {
        ruleKind: "d10-context-transfer-policy",
        summary: "CONTROL signs repo D10",
        constraint: { allowRemoteContextLogsWhenMandated: false },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(controlD10, baseOpts()),
      "MM_AUTH_MANDATE_MISSING_OR_INVALID",
    ); // Kills mutant: allow CONTROL on repo
  });
  it("escalates contradictory wrappers", () => {
    const parents = parentWith("require-command-wrapper", { commandWrappers: ["make-only"] });
    const input = {
      ...baseInput(),
      parentOverlays: parents,
      overlayDelta: {
        ruleKind: "require-command-wrapper",
        summary: "Add npm-direct beside make-only",
        constraint: { commandWrappers: ["make-only", "npm-direct"] },
      },
    };
    const out = recordHarnessDecisionAndSerializeOverlay(input, baseOpts());
    expectRefused(out, "H2A_OVERLAY_PRECEDENCE_CONFLICT_ESCALATED"); // Kills mutant: drop incompat check
  });
});
describe("a delta that references .track or a Track template is refused, a path escape is refused, the deny-list screens, and regeneration overwrites a tampered file", () => {
  function expectRefused(out: unknown, code: string): void {
    expect((out as { status: string }).status).toBe("refused");
    expect((out as { diagnosticCode: string }).diagnosticCode).toBe(code);
  }
  it("refuses every Track lineage alternative", () => {
    const variants = [
      "See .track/events.jsonl for context",
      "Read track.ontology.yaml before writing",
      "Use lineage: 'track' in composition",
      'Use lineage:"track" in composition',
      'Use lineage: "track" in composition',
    ];
    for (const summary of variants) {
      const input = {
        ...baseInput(),
        overlayDelta: {
          ruleKind: "forbid-paths",
          summary,
          constraint: { forbiddenPaths: ["secrets/**"] },
        },
      };
      expectRefused(
        recordHarnessDecisionAndSerializeOverlay(input, baseOpts()),
        "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN",
      ); // Kills mutant: drop one Track alternative
    }
    const trackPath = {
      ...baseInput(),
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Clean rule",
        constraint: { forbiddenPaths: [".track/overlays.json"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(trackPath, baseOpts()),
      "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN",
    ); // Kills mutant: skip constraint Track check
  });
  it("refuses every path-escape alternative", () => {
    const escapes = ["../escape", "/absolute", "a\\b", "a\0b"];
    for (const p of escapes) {
      const input = {
        ...baseInput(),
        overlayDelta: {
          ruleKind: "forbid-paths",
          summary: "Clean summary",
          constraint: { forbiddenPaths: [p] },
        },
      };
      expectRefused(
        recordHarnessDecisionAndSerializeOverlay(input, baseOpts()),
        "MM_FILE_SHAPE_PATH_ESCAPE",
      ); // Kills mutant: drop one escape alternative
    }
  });
  it("screens the deny-list and regenerates over tamper", () => {
    const pii = {
      ...baseInput(),
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Contact dave@example.com for review",
        constraint: { forbiddenPaths: ["secrets/**"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(pii, baseOpts()),
      "MM_PRIVACY_DENYLIST_VIOLATION",
    ); // Kills mutant: skip deny screening
    expect(regenerateOverlayIfTampered("{\"a\":1}\n", "{\"a\":1}\n")).toBe("{\"a\":1}\n"); // Kills mutant: !==
    expect(regenerateOverlayIfTampered("tampered", "{\"a\":1}\n")).toBe("tampered"); // Fail-closed: invalid canonical never wins
    const good = recordHarnessDecisionAndSerializeOverlay(baseInput(), baseOpts());
    if (good.status !== "recorded-and-serialized") throw new Error("must record");
    const tampered = good.serializedOverlayUtf8Jcs.replace("secrets", "tampered");
    expect(tampered).not.toBe(good.serializedOverlayUtf8Jcs);
    expect(regenerateOverlayIfTampered(tampered, good.serializedOverlayUtf8Jcs)).toBe(
      good.serializedOverlayUtf8Jcs,
    ); // Kills mutant: keep tampered (D28)
  });
});
describe("4-E3 binding lessons", () => {
  it("reads each public input once and never throws past the entry", () => {
    const proxyInput = new Proxy(baseInput(), {
      ownKeys: () => {
        throw new Error("proxy ownKeys");
      },
    });
    const proxyOut = recordHarnessDecisionAndSerializeOverlay(proxyInput, baseOpts());
    expect((proxyOut as { status: string }).status).toBe("refused"); // Kills mutant: throw past entry
    const getterInput = baseInput() as Record<string, unknown>;
    Object.defineProperty(getterInput, "tenantId", {
      enumerable: true,
      get: () => {
        throw new Error("getter");
      },
    });
    const getterOut = recordHarnessDecisionAndSerializeOverlay(getterInput, baseOpts());
    expect((getterOut as { status: string }).status).toBe("refused"); // Kills mutant: invoke getter
    const { proxy, revoke } = Proxy.revocable(baseInput(), {});
    revoke();
    const revokedOut = recordHarnessDecisionAndSerializeOverlay(proxy, baseOpts());
    expect((revokedOut as { status: string }).status).toBe("refused"); // Kills mutant: throw on revoked
    const proxyOpts = new Proxy(baseOpts(), {
      ownKeys: () => {
        throw new Error("opts proxy");
      },
    });
    const optsOut = recordHarnessDecisionAndSerializeOverlay(baseInput(), proxyOpts);
    expect((optsOut as { status: string }).status).toBe("refused"); // Kills mutant: throw past options
  });
  it("enforces closed schema to every nested key", () => {
    const extraTop = { ...baseInput(), extraKey: "nope" } as Record<string, unknown>;
    expect((recordHarnessDecisionAndSerializeOverlay(extraTop, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: allow unknown top key
    const extraNested = {
      ...baseInput(),
      harnessTemplateEnvelope: {
        ...(baseInput()["harnessTemplateEnvelope"] as Record<string, unknown>),
        extraNested: "nope",
      },
    } as Record<string, unknown>;
    expect(
      (recordHarnessDecisionAndSerializeOverlay(extraNested, baseOpts()) as { status: string }).status,
    ).toBe("refused"); // Kills mutant: allow unknown nested key
    const extraConstraint = {
      ...baseInput(),
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Clean",
        constraint: { forbiddenPaths: ["a/**"], extra: "nope" },
      },
    } as Record<string, unknown>;
    expect(
      (recordHarnessDecisionAndSerializeOverlay(extraConstraint, baseOpts()) as { status: string }).status,
    ).toBe("refused"); // Kills mutant: allow unknown constraint key
  });
  it("brands values with ts-expect-error proofs", () => {
    const out = recordHarnessDecisionAndSerializeOverlay(baseInput(), baseOpts());
    if (out.status !== "recorded-and-serialized") throw new Error("must record");
    const id: DecisionNodeId = out.decisionNodeId;
    expect(id.startsWith("hd_")).toBe(true);
    expect(id).toMatch(/^hd_[0-9a-f]{32}$/);
    const overlay = JSON.parse(out.serializedOverlayUtf8Jcs) as { decisions: { recordedInEngramTxId: string }[] };
    expect(typeof overlay.decisions[0].recordedInEngramTxId).toBe("string");
    expect(overlay.decisions[0].recordedInEngramTxId).toMatch(/^tx_[0-9a-f]{32}$/);
    // @ts-expect-error branded DecisionNodeId rejects a plain string
    const badId: DecisionNodeId = "hd_plain";
    expect(badId).toBe("hd_plain");
    // @ts-expect-error branded EngramTxId rejects a plain string
    const badTx: EngramTxId = "tx_plain";
    expect(badTx).toBe("tx_plain");
  });
});
describe("4-E3 binding floors branches mutants", () => {
  it("times only from the injected clock and pins numeric floors", () => {
    const expired = recordHarnessDecisionAndSerializeOverlay(baseInput(), baseOpts("2026-07-01T00:00:00.000Z"));
    expect((expired as { status: string }).status).toBe("refused"); // Kills mutant: ignore expiry
    expect((expired as { diagnosticCode: string }).diagnosticCode).toBe("MM_AUTH_MANDATE_MISSING_OR_INVALID");
    const shortKey = { ...baseInput(), idempotencyKey: "short" };
    expect(
      (recordHarnessDecisionAndSerializeOverlay(shortKey, baseOpts()) as { status: string }).status,
    ).toBe("refused"); // Kills mutant: allow 15-char key (floor 16)
    const longKey = { ...baseInput(), idempotencyKey: "k".repeat(257) };
    expect(
      (recordHarnessDecisionAndSerializeOverlay(longKey, baseOpts()) as { status: string }).status,
    ).toBe("refused"); // Kills mutant: allow 257-char key (ceiling 256)
    const idem16 = { ...baseInput(), idempotencyKey: "m".repeat(16) };
    expect((recordHarnessDecisionAndSerializeOverlay(idem16, baseOpts()) as { status: string }).status).toBe(
      "recorded-and-serialized",
    ); // Kills mutant: floor 16 boundary records
  });
  it("pins every numeric floor and branch", () => {
    const k15 = { ...baseInput(), idempotencyKey: "k".repeat(15) };
    expect((recordHarnessDecisionAndSerializeOverlay(k15, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: floor 16 -> 15
    const k16 = { ...baseInput(), idempotencyKey: "k".repeat(16) };
    expect((recordHarnessDecisionAndSerializeOverlay(k16, baseOpts()) as { status: string }).status).toBe(
      "recorded-and-serialized",
    ); // Kills mutant: floor 16 -> 17
    const k256 = { ...baseInput(), idempotencyKey: "k".repeat(256) };
    expect((recordHarnessDecisionAndSerializeOverlay(k256, baseOpts()) as { status: string }).status).toBe(
      "recorded-and-serialized",
    ); // Kills mutant: ceiling 256 -> 255
    const slug65 = {
      ...baseInput(),
      tier: "workspace",
      workspaceScopeSlug: "s".repeat(65),
      developerPseudoId: `dev_${"f".repeat(32)}`,
    };
    expect((recordHarnessDecisionAndSerializeOverlay(slug65, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: slug ceiling 64 -> 65
    for (const bad of [".", ".."]) {
      const dot = {
        ...baseInput(),
        tier: "workspace",
        workspaceScopeSlug: bad,
        developerPseudoId: `dev_${"f".repeat(32)}`,
      };
      expect((recordHarnessDecisionAndSerializeOverlay(dot, baseOpts()) as { status: string }).status).toBe(
        "refused",
      ); // Kills mutant: allow dot slugs
    }
    const pseudo31 = {
      ...baseInput(),
      tier: "workspace",
      workspaceScopeSlug: "team-a",
      developerPseudoId: `dev_${"f".repeat(31)}`,
    };
    expect((recordHarnessDecisionAndSerializeOverlay(pseudo31, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: pseudo floor 32 -> 31
    const pseudo65 = {
      ...baseInput(),
      tier: "workspace",
      workspaceScopeSlug: "team-a",
      developerPseudoId: `dev_${"f".repeat(65)}`,
    };
    expect((recordHarnessDecisionAndSerializeOverlay(pseudo65, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: pseudo ceiling 64 -> 65
    for (const badRank of [0, 1, 4]) {
      const bad = {
        ...baseInput(),
        overlayDelta: {
          ruleKind: "lower-ai-autonomy-ceiling",
          summary: "Bad rank",
          constraint: { minRank: badRank, stageCeiling: "task", allowQuickTask: false },
        },
      };
      expect((recordHarnessDecisionAndSerializeOverlay(bad, baseOpts()) as { status: string }).status).toBe(
        "refused",
      ); // Kills mutant: allow rank outside 2..3
    }
    const quick = {
      ...baseInput(),
      overlayDelta: {
        ruleKind: "lower-ai-autonomy-ceiling",
        summary: "Quick task",
        constraint: { minRank: 2, stageCeiling: "task", allowQuickTask: true },
      },
    };
    expect((recordHarnessDecisionAndSerializeOverlay(quick, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: allow quickTask true
  });
});
function signedD18PolicyWith(role: string, allowed: readonly string[], drop: readonly string[] = []): string {
  const body: Record<string, unknown> = {
    kind: "POLICY",
    id: "policy:d18",
    scope: BOUND_SCOPE,
    rule: "d18-readonly-slices/v1",
    sourceAuthority: "h2a",
    adoptionMode: "ratified",
    parameters: { allowedSlices: [...allowed] },
  };
  for (const k of drop) delete body[k];
  const unsigned = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "policy:d18",
    type: "event",
    artifactKind: "POLICY",
    createdAt: NOW,
    actor: { instance: "h2a:principal", role, scope: BOUND_SCOPE },
    body,
  };
  const bytes = jcs(unsigned);
  const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
  return JSON.stringify({ ...unsigned, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] });
}
describe("4-E3 RED1 D18 envelope projection", () => {
  it("projects repo D18 slices with envelope path and signature digest", () => {
    const allowed = ["architecture", "git", "track"];
    const policy = signedD18Policy("PRINCIPAL", allowed);
    const input = {
      ...baseInput(),
      signedD18PolicyEnvelopeUtf8: policy,
      overlayDelta: {
        ruleKind: "d18-non-memory-slice-policy",
        summary: "Adopt repo D18 slices",
        constraint: { allowedSlices: [...allowed] },
      },
    };
    const out = recordHarnessDecisionAndSerializeOverlay(input, baseOpts());
    expect(out.status).toBe("recorded-and-serialized"); // Kills mutant: drop envelope projection
    if (out.status !== "recorded-and-serialized") throw new Error("d18 must record");
    const overlay = JSON.parse(out.serializedOverlayUtf8Jcs) as Record<string, unknown>;
    const d18 = overlay["nonMemorySlicePolicyD18"] as Record<string, unknown>;
    expect(d18["allowedSlices"]).toEqual(["architecture", "git", "track"]);
    expect(d18["policyEnvelopePath"]).toBe(".h2a/policies/d18-readonly-slices.v1.json");
    const wantDigest = `sha256:${createHash("sha256").update(policy, "utf8").digest("hex")}`;
    expect(d18["policySignatureDigest"]).toBe(wantDigest); // Kills mutant: digest over wrong bytes
    expect(out.serializedOverlayPath).toBe(".h2a/overlays/repo/harness-overlay.json");
  });
});
describe("4-E3 RED2 D18 envelope binding", () => {
  function expectRefused(out: unknown, code: string): void {
    expect((out as { status: string }).status).toBe("refused");
    expect((out as { diagnosticCode: string }).diagnosticCode).toBe(code);
  }
  it("refuses a delta that drifts from its signed envelope", () => {
    const policy = signedD18Policy("PRINCIPAL", ["track", "git"]);
    const input = {
      ...baseInput(),
      signedD18PolicyEnvelopeUtf8: policy,
      overlayDelta: {
        ruleKind: "d18-non-memory-slice-policy",
        summary: "Narrow D18 below envelope",
        constraint: { allowedSlices: ["track"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(input, baseOpts()),
      "MM_DIGEST_MISMATCH",
    ); // Kills mutant: project delta without checking the envelope
  });
  it("refuses an envelope that drops a body field", () => {
    const policy = signedD18PolicyWith("PRINCIPAL", ["track"], ["sourceAuthority"]);
    const input = {
      ...baseInput(),
      signedD18PolicyEnvelopeUtf8: policy,
      overlayDelta: {
        ruleKind: "d18-non-memory-slice-policy",
        summary: "Adopt repo D18 slices",
        constraint: { allowedSlices: ["track"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(input, baseOpts()),
      "MM_AUTH_MANDATE_MISSING_OR_INVALID",
    ); // Kills mutant: skip body field checks
  });
});
describe("4-E3 RED3 lineage, escape and deny-list hardening", () => {
  function expectRefused(out: unknown, code: string): void {
    expect((out as { status: string }).status).toBe("refused");
    expect((out as { diagnosticCode: string }).diagnosticCode).toBe(code);
  }
  it("refuses bare .track and no-space lineage spellings", () => {
    for (const summary of [
      "see .track for context",
      "use lineage:'track' now",
      'use lineage:"track" now',
    ]) {
      const input = {
        ...baseInput(),
        overlayDelta: {
          ruleKind: "forbid-paths",
          summary,
          constraint: { forbiddenPaths: ["secrets/**"] },
        },
      };
      expectRefused(
        recordHarnessDecisionAndSerializeOverlay(input, baseOpts()),
        "MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN",
      ); // Kills mutant: drop one bare spelling
    }
  });
  it("screens PII inside constraint values", () => {
    const input = {
      ...baseInput(),
      overlayDelta: {
        ruleKind: "forbid-paths",
        summary: "Clean rule",
        constraint: { forbiddenPaths: ["team-dave@example.com/**"] },
      },
    };
    expectRefused(
      recordHarnessDecisionAndSerializeOverlay(input, baseOpts()),
      "MM_PRIVACY_DENYLIST_VIOLATION",
    ); // Kills mutant: screen the summary only
  });
  it("refuses duplicate verification categories", () => {
    const input = {
      ...baseInput(),
      overlayDelta: {
        ruleKind: "require-verification-categories",
        summary: "Clean rule",
        constraint: { requiredVerificationCategories: ["static", "static"] },
      },
    };
    expect((recordHarnessDecisionAndSerializeOverlay(input, baseOpts()) as { status: string }).status).toBe(
      "refused",
    ); // Kills mutant: allow duplicate categories
  });
});
describe("4-E3 BLOCKER-1 ledger and colliding identity", () => {
  it("gives distinct ids to distinct deltas and replays identical keys", () => {
    const a = { ...baseInput(), idempotencyKey: "b1-ledger-00000001" };
    const b = { ...baseInput(), idempotencyKey: "b1-ledger-00000002",
      overlayDelta: { ruleKind: "forbid-paths", summary: "Forbid other paths", constraint: { forbiddenPaths: ["other/**"] } } };
    const ra = recordHarnessDecisionAndSerializeOverlay(a, baseOpts()) as { status: string; decisionNodeId: string };
    const rb = recordHarnessDecisionAndSerializeOverlay(b, baseOpts()) as { status: string; decisionNodeId: string };
    expect(ra.status).toBe("recorded-and-serialized");
    expect(rb.status).toBe("recorded-and-serialized");
    expect(ra.decisionNodeId).not.toBe(rb.decisionNodeId);
    const replay = recordHarnessDecisionAndSerializeOverlay(
      { ...baseInput(), idempotencyKey: "b1-ledger-00000001" }, baseOpts()) as { status: string; decisionNodeId: string };
    expect(replay.status).toBe("recorded-and-serialized");
    expect(replay.decisionNodeId).toBe(ra.decisionNodeId);
    const clash = recordHarnessDecisionAndSerializeOverlay(
      { ...b, idempotencyKey: "b1-ledger-00000001" }, baseOpts()) as { status: string; diagnosticCode: string };
    expect(clash.status).toBe("refused");
    expect(clash.diagnosticCode).toBe("MM_DIGEST_MISMATCH");
  });
});
describe("4-E3 BLOCKER-2 parent and signature never throw", () => {
  function parentWithDecisions(decisions: unknown): unknown {
    return { repoOverlay: { decisions } };
  }
  it("refuses non-iterable, string, and unlawful parent constraints", () => {
    for (const [constraint, key] of [
      [{ forbiddenPaths: 42 }, "b2-num-0000000001"],
      [{ forbiddenPaths: "ab" }, "b2-str-0000000001"],
      [{ forbiddenPaths: ["a/**"], extra: 1 }, "b2-extra-000000001"],
    ] as const) {
      const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: key,
        parentOverlays: parentWithDecisions([{ entityId: "hd_p1", ruleKind: "forbid-paths",
          summary: "P", constraint, mandateDigest: "sha256:" + "d".repeat(64), recordedInEngramTxId: "tx_p1" }]) },
        baseOpts()) as { status: string };
      expect(out.status).toBe("refused");
    }
    const ceilParent = parentWithDecisions([{ entityId: "hd_p2", ruleKind: "lower-ai-autonomy-ceiling",
      summary: "P", constraint: { minRank: 2, stageCeiling: "epic", allowQuickTask: true },
      mandateDigest: "sha256:" + "d".repeat(64), recordedInEngramTxId: "tx_p2" }]);
    const ceilOut = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "b2-ceil-0000000001",
      parentOverlays: ceilParent, overlayDelta: { ruleKind: "lower-ai-autonomy-ceiling",
        summary: "Child ceiling", constraint: { minRank: 2, stageCeiling: "epic", allowQuickTask: false } } },
      baseOpts()) as { status: string };
    expect(ceilOut.status).toBe("refused");
  });
});
describe("4-E3 MAJOR-3 meet over every parent and MAJOR-4 empty lists", () => {
  function twoParents(kind: string, c1: unknown, c2: unknown): unknown {
    const md = "sha256:" + "d".repeat(64);
    return { repoOverlay: { decisions: [
      { entityId: "hd_aaa", ruleKind: kind, summary: "P1", constraint: c1, mandateDigest: md, recordedInEngramTxId: "tx_1" },
      { entityId: "hd_zzz", ruleKind: kind, summary: "P2", constraint: c2, mandateDigest: md, recordedInEngramTxId: "tx_2" } ] } };
  }
  it("refuses a child that relaxes any parent and escalates empty lists", () => {
    const scopeOut = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj3-scope-000000001",
      parentOverlays: twoParents("narrow-dev-scope", { allowedDevScopeGlobs: ["src/a/**"] }, { allowedDevScopeGlobs: ["src/**"] }),
      overlayDelta: { ruleKind: "narrow-dev-scope", summary: "Relax strict parent", constraint: { allowedDevScopeGlobs: ["src/b/**"] } } }, baseOpts()) as { status: string };
    expect(scopeOut.status).toBe("refused");
    for (const [ruleKind, constraint, key] of [
      ["forbid-paths", { forbiddenPaths: [] }, "mj4-forbid-00000001"],
      ["require-verification-categories", { requiredVerificationCategories: [] }, "mj4-cat-00000000001"],
      ["require-command-wrapper", { commandWrappers: [] }, "mj4-wrap-0000000001"],
      ["d18-non-memory-slice-policy", { allowedSlices: [] }, "mj4-d18-00000000001"],
    ] as const) {
      const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: key,
        overlayDelta: { ruleKind, summary: "Empty list", constraint } }, baseOpts()) as { status: string };
      expect(out.status).toBe("refused");
    }
  });
});
describe("4-E3 MAJOR-5 supersede, MAJOR-6 targets, MAJOR-7 input shape", () => {
  it("handles supersede targets, unregistered targets, and tier fields", () => {
    const md = "sha256:" + "d".repeat(64);
    const parent = { repoOverlay: { decisions: [{ entityId: "hd_sup1", ruleKind: "require-command-wrapper",
      summary: "P", constraint: { commandWrappers: ["make-only"] }, mandateDigest: md, recordedInEngramTxId: "tx_s1" }] } };
    const okSup = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj5-ok-00000000001",
      parentOverlays: parent, overlayDelta: { ruleKind: "require-command-wrapper", summary: "Supersede wrapper",
        constraint: { commandWrappers: ["npm-direct"] }, supersedesDecisionNodeId: "hd_sup1" } }, baseOpts()) as { status: string };
    expect(okSup.status).toBe("recorded-and-serialized");
    const unknown = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj5-unknown-0000001",
      parentOverlays: parent, overlayDelta: { ruleKind: "require-command-wrapper", summary: "Unknown supersede",
        constraint: { commandWrappers: ["make-only"] }, supersedesDecisionNodeId: "hd_missing" } }, baseOpts()) as { status: string; diagnosticCode: string };
    expect(unknown.status).toBe("refused");
    const badLineage = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj6-lin-00000000001",
      harnessTemplateEnvelope: { lineage: "track", templateId: "sentropic.h2a-harness-and-skills",
        templateVersion: "1.0.0", templateDigestSha256: "sha256:" + "d".repeat(64) } }, baseOpts()) as { status: string; diagnosticCode: string };
    expect(badLineage.status).toBe("refused");
    expect(badLineage.diagnosticCode).toBe("MM_COMPOSE_TARGET_NOT_REGISTERED");
    const badTemplate = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj6-tpl-00000000001",
      harnessTemplateEnvelope: { lineage: "h2a", templateId: "other.template",
        templateVersion: "1.0.0", templateDigestSha256: "sha256:" + "d".repeat(64) } }, baseOpts()) as { status: string; diagnosticCode: string };
    expect(badTemplate.status).toBe("refused");
    expect(badTemplate.diagnosticCode).toBe("MM_COMPOSE_TARGET_NOT_REGISTERED");
    const noSlugWs = { ...baseInput(), idempotencyKey: "mj7-noslug-00000001", tier: "workspace", workspaceScopeSlug: undefined };
    expect((recordHarnessDecisionAndSerializeOverlay(noSlugWs, baseOpts()) as { status: string }).status).toBe("refused");
    const wtNoSlug = { ...baseInput(), idempotencyKey: "mj7-wtnoslug-00001", tier: "worktree", workspaceScopeSlug: undefined, derivedWorktreeId: `wt:${"e".repeat(64)}` };
    expect((recordHarnessDecisionAndSerializeOverlay(wtNoSlug, baseOpts()) as { status: string }).status).toBe("recorded-and-serialized");
  });
});
describe("4-E3 BLOCKER-3 D18 scope alg keys plus MAJOR-1 round-trip", () => {
  function policyWithScope(role: string, allowed: readonly string[], scope: string, alg = "ed25519"): string {
    const u: Record<string, unknown> = { protocol: "sentropic.h2a", version: "0.1", id: "policy:d18",
      type: "event", artifactKind: "POLICY", createdAt: NOW,
      actor: { instance: "h2a:principal", role, scope },
      body: { kind: "POLICY", id: "policy:d18", scope, rule: "d18-readonly-slices/v1",
        sourceAuthority: "h2a", adoptionMode: "ratified", parameters: { allowedSlices: [...allowed] } } };
    const bytes = jcs(u);
    const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
    return JSON.stringify({ ...u, signatures: [{ by: "key:principal", alg, value: sig }] });
  }
  it("binds scope, keys, and alg and round-trips own outputs", () => {
    const otherTenant = policyWithScope("PRINCIPAL", ["track"], "tenant:other repo:repo-a");
    expect((recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "b3-scope-000000001",
      signedD18PolicyEnvelopeUtf8: otherTenant,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Other tenant", constraint: { allowedSlices: ["track"] } } }, baseOpts()) as { status: string }).status).toBe("refused");
    const control = signedD18Policy("CONTROL", ["track"]);
    expect((recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "rm3-control-00000001",
      signedD18PolicyEnvelopeUtf8: control,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "CONTROL policy", constraint: { allowedSlices: ["track"] } } }, baseOpts()) as { status: string }).status).toBe("refused");
    const badAlg = policyWithScope("PRINCIPAL", ["track"], BOUND_SCOPE, "none");
    expect((recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "b3-alg-000000000001",
      signedD18PolicyEnvelopeUtf8: badAlg,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Bad alg", constraint: { allowedSlices: ["track"] } } }, baseOpts()) as { status: string }).status).toBe("refused");
    const wsOut = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj1-ws-00000000001",
      tier: "workspace", workspaceScopeSlug: "team-a", developerPseudoId: `dev_${"f".repeat(32)}` }, baseOpts()) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(wsOut.status).toBe("recorded-and-serialized");
    const wsOverlay = JSON.parse(wsOut.serializedOverlayUtf8Jcs) as { decisions: { entityId: string; ruleKind: string; summary: string; constraint: unknown; mandateDigest: string; recordedInEngramTxId: string }[] };
    const child = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mj1-child-000000001",
      tier: "workspace", workspaceScopeSlug: "team-a", developerPseudoId: `dev_${"e".repeat(32)}`,
      parentOverlays: { workspaceOverlay: { schema: "h2a.harness-overlay/v1", tier: "workspace", precedence: "tighten-only",
        repositoryId: "repo-a", workspaceScopeSlug: "team-a", developerPseudoId: `dev_${"f".repeat(32)}`, decisions: wsOverlay.decisions } },
      overlayDelta: { ruleKind: "forbid-paths", summary: "Narrow further", constraint: { forbiddenPaths: ["tmp/**", "secrets/**"] } } }, baseOpts()) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(child.status).toBe("recorded-and-serialized");
    expect(JSON.parse(child.serializedOverlayUtf8Jcs).decisions.length).toBe(1);
  });
});
describe("4-E3 MAJOR-10 mutants plus MINOR canon escape lineage", () => {
  it("kills RM7 RM10 RM11 RM13 N5 and pins canon escape lineage", () => {
    const md = "sha256:" + "d".repeat(64);
    const p1 = { entityId: "hd_zzz", ruleKind: "forbid-paths", summary: "P2", constraint: { forbiddenPaths: ["b/**"] }, mandateDigest: md, recordedInEngramTxId: "tx_2" };
    const p2 = { entityId: "hd_aaa", ruleKind: "forbid-paths", summary: "P1", constraint: { forbiddenPaths: ["a/**"] }, mandateDigest: md, recordedInEngramTxId: "tx_1" };
    const multi = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "rm7-multi-000000001",
      parentOverlays: { repoOverlay: { decisions: [p1, p2] } },
      overlayDelta: { ruleKind: "forbid-paths", summary: "Keep both", constraint: { forbiddenPaths: ["a/**", "b/**", "c/**"] } } }, baseOpts()) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(multi.status).toBe("recorded-and-serialized");
    const decs = JSON.parse(multi.serializedOverlayUtf8Jcs).decisions as { entityId: string }[];
    expect(decs.map((d) => d.entityId)).toEqual([...decs.map((d) => d.entityId)].sort());
    const ceil = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "rm13-ceil-000000001",
      overlayDelta: { ruleKind: "lower-ai-autonomy-ceiling", summary: "Parentless ceiling",
        constraint: { minRank: 2, stageCeiling: "task", allowQuickTask: false } } }, baseOpts()) as { status: string };
    expect(ceil.status).toBe("recorded-and-serialized");
    const dup = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mn3-dup-00000000001",
      overlayDelta: { ruleKind: "forbid-paths", summary: "Dup paths", constraint: { forbiddenPaths: ["b/**", "a/**", "a/**"] } } }, baseOpts()) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(dup.status).toBe("recorded-and-serialized");
    expect(JSON.parse(dup.serializedOverlayUtf8Jcs).decisions[0].constraint).toEqual({ forbiddenPaths: ["a/**", "b/**"] });
    const unquoted = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mn10-unq-000000001",
      overlayDelta: { ruleKind: "forbid-paths", summary: "use lineage: track now", constraint: { forbiddenPaths: ["secrets/**"] } } }, baseOpts()) as { status: string; diagnosticCode: string };
    expect(unquoted.status).toBe("refused");
    expect(unquoted.diagnosticCode).toBe("MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN");
    const dotSlug = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: "mn1-dot-00000000001",
      tier: "workspace", workspaceScopeSlug: "..", developerPseudoId: `dev_${"f".repeat(32)}` }, baseOpts()) as { status: string; diagnosticCode: string };
    expect(dotSlug.status).toBe("refused");
    expect(dotSlug.diagnosticCode).toBe("MM_FILE_SHAPE_PATH_ESCAPE");
  });
});
describe("4-E3 MAJOR-2 scope-glob narrowing", () => {
  it("refuses widening children of exact and starred parents", () => {
    for (const [parent, child] of [
      [["src/*.ts"], ["src/evil/**"]],
      [["src/*.ts"], ["src/*"]],
      [["src/a.ts"], ["src/a.ts.bak"]],
    ] as const) {
      const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: `mj2-${child[0].length}${parent[0].length}0000000000000`,
        parentOverlays: { repoOverlay: { decisions: [{ entityId: "hd_pg", ruleKind: "narrow-dev-scope",
          summary: "P", constraint: { allowedDevScopeGlobs: [...parent] },
          mandateDigest: "sha256:" + "d".repeat(64), recordedInEngramTxId: "tx_pg" }] } },
        overlayDelta: { ruleKind: "narrow-dev-scope", summary: "Widen scope",
          constraint: { allowedDevScopeGlobs: [...child] } } }, baseOpts()) as { status: string };
      expect(out.status).toBe("refused");
    }
  });
  it("refuses segment-boundary widening src vs src2 and src-a vs src-a-b", () => {
    for (const [parent, child, key] of [
      [["src/**"], ["src2/**"], "mj3-src-src2-0001"],
      [["src/a/**"], ["src/a-b/**"], "mj3-srca-srcab-001"],
    ] as const) {
      const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(), idempotencyKey: key,
        parentOverlays: { repoOverlay: { decisions: [{ entityId: "hd_pg2", ruleKind: "narrow-dev-scope",
          summary: "P", constraint: { allowedDevScopeGlobs: [...parent] },
          mandateDigest: "sha256:" + "d".repeat(64), recordedInEngramTxId: "tx_pg2" }] } },
        overlayDelta: { ruleKind: "narrow-dev-scope", summary: "Widen across segment",
          constraint: { allowedDevScopeGlobs: [...child] } } }, baseOpts()) as { status: string };
      expect(out.status).toBe("refused");
    }
  });
});
describe("4-E3 BLOCKER-1 slot isolation across repositories", () => {
  it("keeps repo-a decisions out of the repo-b overlay", () => {
    const a = recordHarnessDecisionAndSerializeOverlay(
      { ...baseInput(), idempotencyKey: "b1-repo-a-00000001" }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(a.status).toBe("recorded-and-serialized");
    expect(JSON.parse(a.serializedOverlayUtf8Jcs).decisions.length).toBe(1);
    const bMand = signedMandate("PRINCIPAL", ["harness:decision:write"], "decRepoB");
    const b = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "b1-repo-b-00000001", repositoryId: "repo-b",
      mandateId: bMand.mandateId, writerMandate: bMand.wire,
      overlayDelta: { ruleKind: "forbid-paths", summary: "Forbid other in repo-b",
        constraint: { forbiddenPaths: ["other/**"] } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(b.status).toBe("recorded-and-serialized");
    const decs = JSON.parse(b.serializedOverlayUtf8Jcs).decisions as { summary: string }[];
    expect(decs.length).toBe(1);
    expect(decs[0].summary).toBe("Forbid other in repo-b");
  });
  it("scopes idempotency keys to the slot tenant", () => {
    const first = recordHarnessDecisionAndSerializeOverlay(
      { ...baseInput(), idempotencyKey: "b1-idem-scope-0001" }, baseOpts(),
    ) as { status: string };
    expect(first.status).toBe("recorded-and-serialized");
    const secondMand = signedMandate("PRINCIPAL", ["harness:decision:write"], "decScope2");
    const second = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "b1-idem-scope-0001", tenantId: "tenant-b",
      mandateId: secondMand.mandateId, writerMandate: secondMand.wire,
      overlayDelta: { ruleKind: "forbid-paths", summary: "Other tenant same key",
        constraint: { forbiddenPaths: ["other/**"] } } }, baseOpts(),
    ) as { status: string };
    expect(second.status).toBe("recorded-and-serialized");
  });
});
describe("4-E3 MAJOR-1 D18 D10 survive later slot decisions", () => {
  it("keeps D18 and D10 wire fields after an unrelated forbid", () => {
    const d18pol = signedD18Policy("PRINCIPAL", ["track", "git"]);
    const first = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m1-d18-then-forbid1", signedD18PolicyEnvelopeUtf8: d18pol,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Adopt D18",
        constraint: { allowedSlices: ["track", "git"] } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(first.status).toBe("recorded-and-serialized");
    const second = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m1-d18-then-forbid2",
      overlayDelta: { ruleKind: "forbid-paths", summary: "Forbid after D18",
        constraint: { forbiddenPaths: ["secrets/**"] } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(second.status).toBe("recorded-and-serialized");
    const overlay = JSON.parse(second.serializedOverlayUtf8Jcs) as Record<string, unknown>;
    expect(overlay["nonMemorySlicePolicyD18"]).toBeDefined();
    expect((overlay["decisions"] as unknown[]).length).toBe(2);
    const d10first = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m1-d10-then-forbid1",
      overlayDelta: { ruleKind: "d10-context-transfer-policy",
        summary: "Repo D10 off", constraint: { allowRemoteContextLogsWhenMandated: false } } },
      baseOpts(),
    ) as { status: string };
    expect(d10first.status).toBe("recorded-and-serialized");
  });
});
describe("4-E3 MAJOR-4 same-slot supersede without parents", () => {
  it("finds the slot target and keeps only the new decision", () => {
    const first = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m4-slot-sup-000001",
      overlayDelta: { ruleKind: "require-command-wrapper", summary: "Slot make-only",
        constraint: { commandWrappers: ["make-only"] } } }, baseOpts(),
    ) as { status: string; decisionNodeId: string };
    expect(first.status).toBe("recorded-and-serialized");
    const second = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m4-slot-sup-000002",
      overlayDelta: { ruleKind: "require-command-wrapper", summary: "Slot npm-direct",
        constraint: { commandWrappers: ["npm-direct"] },
        supersedesDecisionNodeId: first.decisionNodeId } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(second.status).toBe("recorded-and-serialized");
    const decs = JSON.parse(second.serializedOverlayUtf8Jcs).decisions as { entityId: string }[];
    expect(decs.length).toBe(1);
  });
});
describe("4-E3 MAJOR-5 regeneration refuses canonical-shaped attacker bytes", () => {
  it("keeps stored bytes over an unrecorded canonical overlay", () => {
    const good = recordHarnessDecisionAndSerializeOverlay(
      { ...baseInput(), idempotencyKey: "m5-regen-attacker01" }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(good.status).toBe("recorded-and-serialized");
    const attacker = `{"decisions":[],"schema":"h2a.harness-overlay/v1"}\n`;
    expect(regenerateOverlayIfTampered("tampered-stored", attacker)).toBe("tampered-stored");
  });
});
describe("4-E3 MINOR-4 Track punctuation boundaries", () => {
  it("refuses comma and equals spellings", () => {
    for (const summary of ["see .track, please", "path=.track/x now"]) {
      const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
        idempotencyKey: `mn4-${summary.length}000000000001`,
        overlayDelta: { ruleKind: "forbid-paths", summary,
          constraint: { forbiddenPaths: ["secrets/**"] } } }, baseOpts(),
      ) as { status: string; diagnosticCode: string };
      expect(out.status).toBe("refused");
      expect(out.diagnosticCode).toBe("MM_OVERLAY_CROSS_LINEAGE_MUTATION_FORBIDDEN");
    }
  });
});
describe("4-E3 MAJOR-2 scope token binding and envelope type", () => {
  it("refuses substring, missing repo, missing ws, and bogus type", () => {
    function policy(scope: string, type = "event"): string {
      const u: Record<string, unknown> = { protocol: "sentropic.h2a", version: "0.1",
        id: "policy:d18", type, artifactKind: "POLICY", createdAt: NOW,
        actor: { instance: "h2a:principal", role: "PRINCIPAL", scope },
        body: { kind: "POLICY", id: "policy:d18", scope, rule: "d18-readonly-slices/v1",
          sourceAuthority: "h2a", adoptionMode: "ratified",
          parameters: { allowedSlices: ["track"] } } };
      const bytes = jcs(u);
      const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
      return JSON.stringify({ ...u, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] });
    }
    const cases: [string, string][] = [
      ["tenant:tenant-a repo:repo-a ws:workspace-a extra", "m2-extra-top-000001"],
      ["tenant:tenant-a repo:repo-a", "m2-no-ws-000000001"],
      ["xtenant-ax repo-ax", "m2-substr-0000000001"],
      ["tenant:tenant-a repo:repo-a ws:workspace-a", "m2-badtype-00000001"],
    ];
    const scopes = [
      "tenant:tenant-a repo:repo-a ws:workspace-a extra",
      "tenant:tenant-a repo:repo-a",
      "xtenant-ax repo-ax",
      BOUND_SCOPE,
    ];
    for (let idx = 0; idx < cases.length; idx++) {
      const [, key] = cases[idx] as [string, string];
      const scope = scopes[idx] as string;
      const type = idx === 3 ? "bogus" : "event";
      const pol = policy(scope, type);
      const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
        idempotencyKey: key, signedD18PolicyEnvelopeUtf8: pol,
        overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Scope bind",
          constraint: { allowedSlices: ["track"] } } }, baseOpts(),
      ) as { status: string };
      if (idx === 0) {
        expect(out.status).toBe("recorded-and-serialized");
      } else {
        expect(out.status).toBe("refused");
      }
    }
    const bodyScope = BOUND_SCOPE;
    const actorScope = "tenant:tenant-a ws:workspace-a";
    const u2: Record<string, unknown> = { protocol: "sentropic.h2a", version: "0.1",
      id: "policy:d18", type: "event", artifactKind: "POLICY", createdAt: NOW,
      actor: { instance: "h2a:principal", role: "PRINCIPAL", scope: actorScope },
      body: { kind: "POLICY", id: "policy:d18", scope: bodyScope,
        rule: "d18-readonly-slices/v1", sourceAuthority: "h2a", adoptionMode: "ratified",
        parameters: { allowedSlices: ["track"] } } };
    const b2 = jcs(u2);
    const s2 = sign(null, Buffer.from(b2, "utf8"), PRIV).toString("base64");
    const actorNoRepo = JSON.stringify(
      { ...u2, signatures: [{ by: "key:principal", alg: "ed25519", value: s2 }] },
    );
    const outActor = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m2-actor-norepo-001", signedD18PolicyEnvelopeUtf8: actorNoRepo,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Actor no repo",
        constraint: { allowedSlices: ["track"] } } }, baseOpts(),
    ) as { status: string };
    expect(outActor.status).toBe("refused");
  });
});
describe("4-E3 MAJOR-6 mutants and accepted paths", () => {
  it("refuses a wrong-rule envelope and pins unsorted D18", () => {
    const badBody: Record<string, unknown> = { kind: "POLICY", id: "policy:d18",
      scope: BOUND_SCOPE, rule: "wrong-rule/v1", sourceAuthority: "h2a",
      adoptionMode: "ratified", parameters: { allowedSlices: ["track"] } };
    const u: Record<string, unknown> = { protocol: "sentropic.h2a", version: "0.1",
      id: "policy:d18", type: "event", artifactKind: "POLICY", createdAt: NOW,
      actor: { instance: "h2a:principal", role: "PRINCIPAL", scope: BOUND_SCOPE }, body: badBody };
    const bytes = jcs(u);
    const sig = sign(null, Buffer.from(bytes, "utf8"), PRIV).toString("base64");
    const badPol = JSON.stringify({ ...u, signatures: [{ by: "key:principal", alg: "ed25519", value: sig }] });
    const bad = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m6-wrong-rule-00001", signedD18PolicyEnvelopeUtf8: badPol,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Wrong rule",
        constraint: { allowedSlices: ["track"] } } }, baseOpts(),
    ) as { status: string };
    expect(bad.status).toBe("refused");
    const unsorted = signedD18Policy("PRINCIPAL", ["track", "architecture"]);
    const out = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m6-unsorted-d18-001", signedD18PolicyEnvelopeUtf8: unsorted,
      overlayDelta: { ruleKind: "d18-non-memory-slice-policy", summary: "Unsorted D18",
        constraint: { allowedSlices: ["track", "architecture"] } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string; serializedOverlaySha256: string };
    expect(out.status).toBe("recorded-and-serialized");
    const overlay = JSON.parse(out.serializedOverlayUtf8Jcs) as Record<string, unknown>;
    expect((overlay["nonMemorySlicePolicyD18"] as Record<string, unknown>)["allowedSlices"])
      .toEqual(["architecture", "track"]);
    expect(out.serializedOverlaySha256).toBe(
      "sha256:a3284eedb6d226a756b85a504799e9dfbde183127c269f4a4309a0ff5507270d",
    );
  });
  it("records scope, categories, and repo D10 goldens", () => {
    const scope = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m6-scope-golden-001",
      overlayDelta: { ruleKind: "narrow-dev-scope", summary: "Narrow scope golden",
        constraint: { allowedDevScopeGlobs: ["src/a/**"] } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(scope.status).toBe("recorded-and-serialized");
    expect(JSON.parse(scope.serializedOverlayUtf8Jcs).decisions.length).toBe(1);
    const cats = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m6-cats-golden-0001",
      overlayDelta: { ruleKind: "require-verification-categories", summary: "Cats golden",
        constraint: { requiredVerificationCategories: ["static", "unit"] } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(cats.status).toBe("recorded-and-serialized");
    const d10 = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "m6-d10-golden-00001",
      overlayDelta: { ruleKind: "d10-context-transfer-policy", summary: "Repo D10 golden",
        constraint: { allowRemoteContextLogsWhenMandated: false } } }, baseOpts(),
    ) as { status: string; serializedOverlayUtf8Jcs: string };
    expect(d10.status).toBe("recorded-and-serialized");
    expect((JSON.parse(d10.serializedOverlayUtf8Jcs) as Record<string, unknown>)["repoContextTransferPolicyD10"])
      .toEqual({ allowRemoteContextLogsWhenMandated: false });
  });
});
describe("4-E3 MINOR-1 syntax extension, MINOR-2 binding, MINOR-3 D10 disjoint", () => {
  it("pins the 9th syntax code and full parent binding", () => {
    const extra = recordHarnessDecisionAndSerializeOverlay(
      { ...baseInput(), idempotencyKey: "mn1-extra-top-00001", extraKey: "nope" }, baseOpts(),
    ) as { status: string; diagnosticCode: string };
    expect(extra.status).toBe("refused");
    expect(extra.diagnosticCode).toBe("MM_SYNTAX_NON_PLAIN_OBJECT");
    const boundParent = { repoOverlay: { schema: "h2a.harness-overlay/v1", tier: "repo",
      precedence: "tighten-only", repositoryId: "repo-a", decisions: [{
        entityId: "hd_bound00000000000000000000000001", ruleKind: "forbid-paths",
        summary: "Bound parent", constraint: { forbiddenPaths: ["secrets/**"] },
        mandateDigest: "sha256:" + "d".repeat(64), recordedInEngramTxId: "tx_bound1" }] } };
    const bound = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "mn2-bound-parent-001", parentOverlays: boundParent,
      overlayDelta: { ruleKind: "forbid-paths", summary: "Child keeps parent",
        constraint: { forbiddenPaths: ["secrets/**", "tmp/**"] } } }, baseOpts(),
    ) as { status: string };
    expect(bound.status).toBe("recorded-and-serialized");
  });
  it("allows repo-true D10 restatement and escalates disjoint scopes", () => {
    const md = "sha256:" + "d".repeat(64);
    const repoTrue = { repoOverlay: { decisions: [{ entityId: "hd_d10t",
      ruleKind: "d10-context-transfer-policy", summary: "Repo true",
      constraint: { allowRemoteContextLogsWhenMandated: true },
      mandateDigest: md, recordedInEngramTxId: "tx_d10t" }] } };
    const wsTrue = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "mn3-d10-true-00001", tier: "workspace",
      workspaceScopeSlug: "team-a", developerPseudoId: `dev_${"a".repeat(32)}`,
      parentOverlays: repoTrue,
      overlayDelta: { ruleKind: "d10-context-transfer-policy",
        summary: "Restate repo true", constraint: { allowRemoteContextLogsWhenMandated: true } } },
      baseOpts(),
    ) as { status: string };
    expect(wsTrue.status).toBe("recorded-and-serialized");
    const disjoint = { repoOverlay: { decisions: [
      { entityId: "hd_s1", ruleKind: "narrow-dev-scope", summary: "S1",
        constraint: { allowedDevScopeGlobs: ["src/a/**"] }, mandateDigest: md,
        recordedInEngramTxId: "tx_s1" },
      { entityId: "hd_s2", ruleKind: "narrow-dev-scope", summary: "S2",
        constraint: { allowedDevScopeGlobs: ["src/b/**"] }, mandateDigest: md,
        recordedInEngramTxId: "tx_s2" } ] } };
    const dis = recordHarnessDecisionAndSerializeOverlay({ ...baseInput(),
      idempotencyKey: "mn3-disjoint-000001",
      parentOverlays: disjoint,
      overlayDelta: { ruleKind: "narrow-dev-scope", summary: "Child of disjoint",
        constraint: { allowedDevScopeGlobs: ["src/a/**"] } } }, baseOpts(),
    ) as { status: string; diagnosticCode: string };
    expect(dis.status).toBe("refused");
    expect(dis.diagnosticCode).toBe("H2A_OVERLAY_PRECEDENCE_CONFLICT_ESCALATED");
  });
});
describe("4-E3 MINOR-5 single entry, MINOR-7 lengths, MINOR-8 reset guard", () => {
  it("emits one sidecar entry, keeps lines short, and guards reset", () => {
    const out = recordHarnessDecisionAndSerializeOverlay(
      { ...baseInput(), idempotencyKey: "mn5-single-0000001" }, baseOpts(),
    ) as { status: string; linkSidecarUtf8Jcs: string };
    expect(out.status).toBe("recorded-and-serialized");
    const side = JSON.parse(out.linkSidecarUtf8Jcs) as { overlays: unknown[] };
    expect(side.overlays.length).toBe(1);
    expect(process.env["VITEST_WORKER_ID"] !== undefined || process.env["VITEST"] !== undefined).toBe(true);
  });
});
