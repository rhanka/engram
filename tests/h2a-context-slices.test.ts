import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createRulesSliceProvider } from "../src/h2a-lineage/context-slice-provider.js";
import * as providerModule from "../src/h2a-lineage/context-slice-provider.js";
import * as viewModule from "../src/session-context/view.js";
import {
  diffSessionContextViews,
  evaluateSessionContextView,
} from "../src/session-context/view.js";
import type {
  SessionContextQueryV1,
  Sha256Digest,
} from "../src/session-front-contracts.js";

const sha256Text = (t: string): Sha256Digest =>
  `sha256:${createHash("sha256").update(t, "utf8").digest("hex")}` as Sha256Digest;
const AGENTS_ACTIVITIES = [
  "scoped-code-and-test-execution", "author-design-and-spec-draft",
  "emit-typed-extraction-and-overlay-proposals", "attest-comprehension",
  "delegate-bounded-subagent",
] as const;
const PRINCIPAL_ACTIVITIES = [
  "ratify-contract-and-engagement", "adopt-owner-policy-and-enforcement-plan",
  "issue-and-revoke-mandate", "ratify-org-manifest",
  "perform-human-own-acts", "authorize-track-mandated-acts",
] as const;
const EXECUTIF_ACTIVITIES = [
  "issue-scoped-mandate", "adopt-policy-and-enforcement-plan",
  "register-lineage-template", "approve-repo-harness-overlay",
  "authorize-delegated-track-mandated-acts",
] as const;
const CONDUCTOR_ACTIVITIES = [
  "propose-org-topology", "sign-engagement-and-amendment",
  "orchestrate-lot-plan-and-workpackages", "reconcile-multi-peer-review",
] as const;
const CONTROL_ACTIVITIES = [
  "impose-and-audit-control-policy",
  "execute-security-and-compliance-verification",
  "third-party-promotion-review", "escalate-precedence-conflict",
] as const;
const MANDATAIRE_ACTIVITIES = [
  "present-decision-dossier", "relay-comprehension-attestation",
  "facilitate-multi-human-channel",
] as const;
const OTHER_ROLE_CASES = [
  { role: "EXECUTIF", summary: "mandate issuance and enforcement-plan adoption",
    activities: EXECUTIF_ACTIVITIES },
  { role: "CONDUCTOR", summary: "multi-instance orchestration and workpackage planning",
    activities: CONDUCTOR_ACTIVITIES },
  { role: "CONTROL", summary: "security and compliance scope-audit runs",
    activities: CONTROL_ACTIVITIES },
  { role: "MANDATAIRE", summary: "decision-dossier presentation without signing",
    activities: MANDATAIRE_ACTIVITIES },
] as const;
const HARNESS_A = { kind: "forbid-paths", summary: "forbid .track and secrets" } as const;
const HARNESS_B = { kind: "require-verification-categories", summary: "require unit and security" } as const;

function makeQuery(roleRef?: string): SessionContextQueryV1 {
  return {
    schemaVersion: "engram.session-context-query/v1",
    queryId: "query_rules_slice_fixture_0001",
    version: 2,
    digest: sha256Text("query-fixture-rules-slice-v2"),
    tenantId: "tenant-rules",
    workspaceId: "workspace-rules",
    derivedWorktreeId: `wt:${"b".repeat(64)}`,
    ...(roleRef === undefined ? {} : { roleRef }),
    trackScope: [],
    ontologies: [],
    pinnedEventRecordIds: [],
    selectors: [],
  };
}
function makeProvider() {
  const out = createRulesSliceProvider({ harnessRules: [HARNESS_A, HARNESS_B] });
  if (!out.ok) throw new Error("fixture snapshot refused");
  return out.provider;
}

describe("tests/h2a-context-slices.test.ts", () => {
  it("the role, its allowed activities and the harness rules in force are items of the rules slice of the view", () => {
    const provider = makeProvider();
    const entries = provider(makeQuery("AGENTS"), "10");
    expect(entries.map((e) => e.ref)).toEqual([
      "rule:role:AGENTS",
      ...AGENTS_ACTIVITIES.map((a) => `rule:activity:${a}`),
      "rule:harness:forbid-paths", "rule:harness:require-verification-categories",
    ]);
    expect(entries[0]).toEqual({ ref: "rule:role:AGENTS",
      text: "role AGENTS: scoped code and test implementation in a feature branch",
      slice: "rules", disclosure: "text", authoredBy: "code",
      sourceEventRecordIds: [] });
    expect(entries[1]).toEqual({
      ref: "rule:activity:scoped-code-and-test-execution",
      text: "activity scoped-code-and-test-execution allowed for AGENTS",
      slice: "rules", disclosure: "text", authoredBy: "code",
      sourceEventRecordIds: [] });
    expect(entries[7]).toEqual({
      ref: "rule:harness:require-verification-categories",
      text: "harness require-verification-categories: require unit and security",
      slice: "rules", disclosure: "text", authoredBy: "code",
      sourceEventRecordIds: [] });
    expect(Object.isFrozen(entries)).toBe(true);
    const view = evaluateSessionContextView({
      query: makeQuery("AGENTS"), cursor: "10", rulesProvider: provider,
      viewMaxTokens: 1_000,
    });
    const rules = view.items.filter((i) => i.slice === "rules");
    expect(rules.map((i) => i.ref)).toEqual(entries.map((e) => e.ref));
    expect(rules[0]).toEqual({ ref: "rule:role:AGENTS",
      digest: sha256Text("role AGENTS: scoped code and test implementation in a feature branch"),
      slice: "rules", change: "added", disclosure: "text", authoredBy: "code",
      sourceEventRecordIds: [] });
    expect(view.readySlices).toContain("rules");
    const principal = makeProvider()(makeQuery("PRINCIPAL"), "10");
    expect(principal.map((e) => e.ref)).toEqual(["rule:role:PRINCIPAL",
      ...PRINCIPAL_ACTIVITIES.map((a) => `rule:activity:${a}`),
      "rule:harness:forbid-paths", "rule:harness:require-verification-categories"]);
    expect(principal[0]).toEqual({ ref: "rule:role:PRINCIPAL",
      text: "role PRINCIPAL: human principal authority over the workspace",
      slice: "rules", disclosure: "text", authoredBy: "code", sourceEventRecordIds: [] });
    for (const c of OTHER_ROLE_CASES) {
      const roleEntries = provider(makeQuery(c.role), "10");
      expect(roleEntries.map((e) => e.ref)).toEqual([`rule:role:${c.role}`,
        ...c.activities.map((a) => `rule:activity:${a}`),
        "rule:harness:forbid-paths", "rule:harness:require-verification-categories"]);
      expect(roleEntries[0]).toEqual({ ref: `rule:role:${c.role}`,
        text: `role ${c.role}: ${c.summary}`, slice: "rules",
        disclosure: "text", authoredBy: "code", sourceEventRecordIds: [] });
    }
  });

  it("they come in full after a reset and as the difference otherwise", () => {
    const provider = makeProvider();
    const query = makeQuery("AGENTS");
    const full = evaluateSessionContextView({
      query, cursor: "10", rulesProvider: provider, viewMaxTokens: 1_000,
    });
    expect(full.items.filter((i) => i.slice === "rules").length).toBe(8);
    const heldAll = new Set(full.items.map((i) => i.ref));
    const diffNone = diffSessionContextViews({ nowView: full, heldRefs: heldAll });
    expect(diffNone.items.filter((i) => i.slice === "rules")).toEqual([]);
    const diffFull = diffSessionContextViews({ nowView: full, heldRefs: new Set() });
    expect(diffFull.items.map((i) => i.ref)).toEqual(full.items.map((i) => i.ref));
    const heldRole = new Set(["rule:role:AGENTS"]);
    const diffRole = diffSessionContextViews({ nowView: full, heldRefs: heldRole });
    expect(diffRole.items.map((i) => i.ref)).toEqual(
      full.items.filter((i) => i.ref !== "rule:role:AGENTS").map((i) => i.ref),
    );
    const noRoleEntries = provider(makeQuery(undefined), "10");
    expect(noRoleEntries.map((e) => e.ref)).toEqual(
      ["rule:harness:forbid-paths", "rule:harness:require-verification-categories"]);
    expect(provider(makeQuery("BOSS"), "10").map((e) => e.ref)).toEqual(
      noRoleEntries.map((e) => e.ref));
    const nonEnumerable = makeQuery("AGENTS");
    Object.defineProperty(nonEnumerable, "roleRef",
      { enumerable: false, configurable: true, value: "AGENTS" });
    expect(provider(nonEnumerable, "10").map((e) => e.ref)).toEqual(
      noRoleEntries.map((e) => e.ref));
    const getterQuery = { ...makeQuery(undefined),
      get roleRef(): string { return "AGENTS"; } };
    expect(provider(getterQuery, "10").map((e) => e.ref)).toEqual(
      noRoleEntries.map((e) => e.ref));
  });

  it("no wire container named roleConsciousnessSlice or harnessEffectiveRules exists", () => {
    expect((providerModule as Record<string, unknown>)["roleConsciousnessSlice"]).toBeUndefined();
    expect((providerModule as Record<string, unknown>)["harnessEffectiveRules"]).toBeUndefined();
    expect((viewModule as Record<string, unknown>)["roleConsciousnessSlice"]).toBeUndefined();
    expect((viewModule as Record<string, unknown>)["harnessEffectiveRules"]).toBeUndefined();
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    for (const rel of ["src/h2a-lineage/context-slice-provider.ts", "src/h2a-lineage/index.ts",
      "src/session-context/view.ts", "src/session-front-contracts.ts"]) {
      const text = readFileSync(join(root, rel), "utf8");
      for (const name of ["roleConsciousnessSlice", "harnessEffectiveRules"]) {
        for (const decl of ["export const", "export type", "export interface"]) {
          expect(text.includes(`${decl} ${name}`)).toBe(false);
        }
      }
    }
    const once = makeProvider()(makeQuery("AGENTS"), "10");
    expect(once.every((e) => e.ref !== "roleConsciousnessSlice"
      && e.ref !== "harnessEffectiveRules")).toBe(true);
    const delivered = evaluateSessionContextView({
      query: makeQuery("AGENTS"), cursor: "10",
      rulesProvider: makeProvider(), viewMaxTokens: 1_000,
    });
    for (const payload of Object.values(delivered.readySlicePayloads)) {
      expect(payload).not.toContain("roleConsciousnessSlice");
      expect(payload).not.toContain("harnessEffectiveRules");
    }
    const serialized = JSON.stringify(delivered);
    expect(serialized).not.toContain("roleConsciousnessSlice");
    expect(serialized).not.toContain("harnessEffectiveRules");
  });

  it("refuses malformed snapshots with stable codes and never throws past the entry", () => {
    const badKind = createRulesSliceProvider({ harnessRules: [{ kind: "BOSS", summary: "x" }] });
    expect(badKind.ok).toBe(false);
    if (!badKind.ok) expect(badKind.refusal).toEqual({
      code: "RULES_SLICE_INVALID_SCHEMA",
      path: "input.harnessRules[0].kind",
      message: "input.harnessRules[0].kind must be one of: forbid-paths, "
        + "narrow-dev-scope, require-verification-categories, "
        + "lower-ai-autonomy-ceiling, require-command-wrapper, "
        + "d18-non-memory-slice-policy, d10-context-transfer-policy",
    });
    const dup = createRulesSliceProvider({ harnessRules: [HARNESS_A, HARNESS_A] });
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.refusal.code).toBe("RULES_SLICE_DUPLICATE_HARNESS_KIND");
      expect(dup.refusal.path).toBe("input.harnessRules");
    }
    const refusalCases: ReadonlyArray<readonly [unknown, string, string]> = [
      [{ harnessRules: [{ kind: "forbid-paths", summary: "" }] },
        "input.harnessRules[0].summary", "RULES_SLICE_INVALID_SCHEMA"],
      [{ harnessRules: [{ kind: "forbid-paths", summary: "x".repeat(1025) }] },
        "input.harnessRules[0].summary", "RULES_SLICE_INVALID_SCHEMA"],
      [{ harnessRules: [{ kind: "forbid-paths",
        summary: "ok" + String.fromCharCode(0) + "forged" }] },
        "input.harnessRules[0].summary", "RULES_SLICE_INVALID_SCHEMA"],
      [{ harnessRules: [{ kind: "forbid-paths",
        summary: String.fromCharCode(0xdc00) }] },
        "input.harnessRules[0].summary", "MM_SYNTAX_NON_PLAIN_OBJECT"],
      [{ harnessRules: [{ kind: "forbid-paths",
        summary: "ok" + String.fromCharCode(0xd800) }] },
        "input.harnessRules[0].summary", "MM_SYNTAX_NON_PLAIN_OBJECT"],
      [{ harnessRules: [{ kind: "forbid-paths", summary: "ok\nforged" }] },
        "input.harnessRules[0].summary", "RULES_SLICE_INVALID_SCHEMA"],
      [{ harnessRules: [{ kind: "forbid-paths", summary: "ok\rforged" }] },
        "input.harnessRules[0].summary", "RULES_SLICE_INVALID_SCHEMA"],
      [{ harnessRules: "x" }, "input.harnessRules", "RULES_SLICE_INVALID_SCHEMA"],
      [{ harnessRules: [{ kind: "forbid-paths", summary: "ok", extra: 1 }] },
        "input.harnessRules[0].extra", "RULES_SLICE_INVALID_SCHEMA"],
    ];
    for (const [raw, path, code] of refusalCases) {
      const r = createRulesSliceProvider(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.refusal.code).toBe(code);
        expect(r.refusal.path).toBe(path);
      }
    }
    const ok1 = createRulesSliceProvider({ harnessRules: [{ kind: "forbid-paths", summary: "a" }] });
    expect(ok1.ok).toBe(true);
    const ok1024 = createRulesSliceProvider({
      harnessRules: [{ kind: "forbid-paths", summary: "x".repeat(1024) }],
    });
    expect(ok1024.ok).toBe(true);
    const rawSnapshot = { harnessRules: [HARNESS_A] };
    const admitted = createRulesSliceProvider(rawSnapshot);
    expect(admitted.ok).toBe(true);
    rawSnapshot.harnessRules.push(HARNESS_B);
    if (admitted.ok) {
      expect(admitted.provider(makeQuery(undefined), "10").map((e) => e.ref)).toEqual(
        ["rule:harness:forbid-paths"]);
    }
    const throwing = new Proxy({ harnessRules: [] } as Record<string, unknown>,
      { getOwnPropertyDescriptor() { throw new Error("boom"); } });
    expect(createRulesSliceProvider(throwing).ok).toBe(false);
    const withGetter = { harnessRules: [] } as Record<string, unknown>;
    Object.defineProperty(withGetter, "harnessRules",
      { enumerable: true, configurable: true, get() { throw new Error("getter"); } });
    expect(createRulesSliceProvider(withGetter).ok).toBe(false);
    const { proxy, revoke } = Proxy.revocable({ harnessRules: [] }, {});
    revoke();
    expect(createRulesSliceProvider(proxy).ok).toBe(false);
    const provider = makeProvider();
    const revokedQuery = Proxy.revocable(makeQuery("AGENTS"), {});
    revokedQuery.revoke();
    expect(() => provider(revokedQuery.proxy as SessionContextQueryV1, "10")).not.toThrow();
    expect(provider(revokedQuery.proxy as SessionContextQueryV1, "10").map((e) => e.ref)).toEqual(
      ["rule:harness:forbid-paths", "rule:harness:require-verification-categories"]);
    const first = provider(makeQuery("AGENTS"), "10");
    const second = provider(makeQuery("AGENTS"), "10");
    expect(second).toEqual(first);
  });
});
