import {
  admitData,
  enterWith,
  listOf,
  oneOf,
  readRecord,
  reading,
  recSpec,
  refuse,
  req,
  textSpec,
} from "../lineage-registry/verdict-ledger.js";
import type { Cursor, SessionContextQueryV1 } from "../session-front-contracts.js";
import type { SessionContextViewEntryV1 } from "../session-context/view.js";
import { H2A_ROLES, type H2ARole } from "./contracts.js";
import { HARNESS_RULE_KINDS, type HarnessRuleKind } from "./precedence-lattice.js";

export const RULES_SLICE_DIAGNOSTIC_CODES = Object.freeze([
  "RULES_SLICE_INVALID_SCHEMA",
  "RULES_SLICE_DUPLICATE_HARNESS_KIND",
  "MM_SYNTAX_NON_PLAIN_OBJECT",
  "MM_SYNTAX_FORBIDDEN_PROTO_KEY",
] as const);
export type RulesSliceDiagnosticCode = (typeof RULES_SLICE_DIAGNOSTIC_CODES)[number];
export interface RulesSliceRefusal {
  readonly code: RulesSliceDiagnosticCode;
  readonly path: string;
  readonly message: string;
}

const ROLE_SUMMARIES: Readonly<Record<H2ARole, string>> = Object.freeze({
  PRINCIPAL: "human principal authority over the workspace",
  EXECUTIF: "mandate issuance and enforcement-plan adoption",
  CONDUCTOR: "multi-instance orchestration and workpackage planning",
  AGENTS: "scoped code and test implementation in a feature branch",
  CONTROL: "security and compliance scope-audit runs",
  MANDATAIRE: "decision-dossier presentation without signing",
});

const ROLE_ALLOWED_ACTIVITIES: Readonly<Record<H2ARole, readonly string[]>> = Object.freeze({
  PRINCIPAL: Object.freeze(["ratify-contract-and-engagement",
    "adopt-owner-policy-and-enforcement-plan", "issue-and-revoke-mandate",
    "ratify-org-manifest", "perform-human-own-acts",
    "authorize-track-mandated-acts"]),
  EXECUTIF: Object.freeze(["issue-scoped-mandate",
    "adopt-policy-and-enforcement-plan", "register-lineage-template",
    "approve-repo-harness-overlay",
    "authorize-delegated-track-mandated-acts"]),
  CONDUCTOR: Object.freeze(["propose-org-topology",
    "sign-engagement-and-amendment",
    "orchestrate-lot-plan-and-workpackages",
    "reconcile-multi-peer-review"]),
  AGENTS: Object.freeze(["scoped-code-and-test-execution",
    "author-design-and-spec-draft",
    "emit-typed-extraction-and-overlay-proposals",
    "attest-comprehension", "delegate-bounded-subagent"]),
  CONTROL: Object.freeze(["impose-and-audit-control-policy",
    "execute-security-and-compliance-verification",
    "third-party-promotion-review", "escalate-precedence-conflict"]),
  MANDATAIRE: Object.freeze(["present-decision-dossier",
    "relay-comprehension-attestation", "facilitate-multi-human-channel"]),
});

export interface RulesHarnessRuleInput {
  readonly kind: HarnessRuleKind;
  readonly summary: string;
}
export interface RulesSliceSnapshotInput {
  readonly harnessRules: readonly RulesHarnessRuleInput[];
}

type Code = RulesSliceDiagnosticCode;
const SCHEMA: Code = "RULES_SLICE_INVALID_SCHEMA";
// Row-local hygiene: the shared ledger already refuses lone surrogates
// (readScalar/isWellFormed), so this covers only what it lets through: NUL,
// LF and CR, which would forge line-oriented view lines (SJ section 2.7). The
// 1..1024 window below counts UTF-16 code units (String.length); no spec line
// sources a width for a harness summary (SJ section 12 uses UTF-8 bytes).
const hasNoNulLfCr = (v: string): boolean =>
  v.indexOf("\u0000") < 0 && v.indexOf("\n") < 0 && v.indexOf("\r") < 0;
const SUMMARY_SPEC = textSpec<Code>(
  (v) => v.length >= 1 && v.length <= 1024 && hasNoNulLfCr(v),
  "be 1..1024 UTF-16 code units with no NUL, LF or CR",
);
const HARNESS_RULE_SPEC = recSpec<Code>({
  kind: req<Code>(oneOf<Code>(...HARNESS_RULE_KINDS)),
  summary: req<Code>(SUMMARY_SPEC),
});
const SNAPSHOT_SPEC = recSpec<Code>({
  harnessRules: req<Code>(listOf<Code>(HARNESS_RULE_SPEC)),
});
const diagOf = (code: Code, path: string, expected: string): RulesSliceRefusal =>
  Object.freeze({ code, path, message: `${path} must ${expected}` });

function admitSnapshot(raw: unknown):
  | { readonly ok: true; readonly value: RulesSliceSnapshotInput }
  | { readonly ok: false; readonly refusal: RulesSliceRefusal } {
  const entered = enterWith<RulesSliceSnapshotInput, Code, RulesSliceRefusal>(
    "input", () => {
      const { data } = readRecord(raw, "input", [], reading("input"));
      const settled = admitData<RulesSliceSnapshotInput, Code>(
        SNAPSHOT_SPEC, data, "input", SCHEMA,
      );
      const seen = new Set<string>();
      for (const rule of settled.harnessRules) {
        if (seen.has(rule.kind)) {
          refuse<Code>(
            "RULES_SLICE_DUPLICATE_HARNESS_KIND",
            "input.harnessRules",
            "hold distinct kinds",
          );
        }
        seen.add(rule.kind);
      }
      return Object.freeze({
        harnessRules: Object.freeze(settled.harnessRules.map((rule) =>
          Object.freeze({ kind: rule.kind, summary: rule.summary }))),
      });
    }, "MM_SYNTAX_NON_PLAIN_OBJECT" as Code,
    (s) => diagOf(s.code, s.path, s.expected),
  );
  if (entered.ok) return { ok: true, value: entered.value };
  const head = entered.diagnostics[0]
    ?? diagOf("MM_SYNTAX_NON_PLAIN_OBJECT", "input", "be readable as plain data");
  return { ok: false, refusal: head };
}

// Queries are plain data (the engine and ingest build them by spread), so a
// roleRef behind a getter or a non-enumerable property reads as unassigned
// (harness rules only) instead of throwing past the entry.
function readRoleRef(query: unknown): H2ARole | undefined {
  try {
    if (typeof query !== "object" || query === null || Array.isArray(query)) {
      return undefined;
    }
    const desc = Reflect.getOwnPropertyDescriptor(query, "roleRef");
    if (desc === undefined) return undefined;
    if (!("value" in desc) || desc.enumerable !== true) return undefined;
    const v = (desc as { readonly value: unknown }).value;
    if (v === undefined) return undefined;
    if (typeof v !== "string") return undefined;
    return (H2A_ROLES as readonly string[]).includes(v) ? (v as H2ARole) : undefined;
  } catch {
    return undefined;
  }
}

// Snapshot seam: the provider closes over one admitted snapshot, so its
// cursor parameter carries no as-of-cursor dimension, and changed harness
// text is not redelivered by the merged ref diff (delivery is by ref). A host
// rebuilding the snapshot after an overlay decision pairs it with a reset.
export function createRulesSliceProvider(
  rawSnapshot: unknown,
):
  | { readonly ok: true; readonly provider: (
    query: SessionContextQueryV1, cursor: Cursor,
  ) => readonly SessionContextViewEntryV1[] }
  | { readonly ok: false; readonly refusal: RulesSliceRefusal } {
  const admitted = admitSnapshot(rawSnapshot);
  if (!admitted.ok) return { ok: false, refusal: admitted.refusal };
  const harness = admitted.value.harnessRules;
  const provider = (
    query: SessionContextQueryV1, _cursor: Cursor,
  ): readonly SessionContextViewEntryV1[] => {
    const role = readRoleRef(query);
    const out: SessionContextViewEntryV1[] = [];
    if (role !== undefined) {
      out.push({ ref: `rule:role:${role}`,
        text: `role ${role}: ${ROLE_SUMMARIES[role]}`,
        slice: "rules", disclosure: "text", authoredBy: "code",
        sourceEventRecordIds: [] });
      for (const activity of ROLE_ALLOWED_ACTIVITIES[role]) {
        out.push({ ref: `rule:activity:${activity}`,
          text: `activity ${activity} allowed for ${role}`,
          slice: "rules", disclosure: "text", authoredBy: "code",
          sourceEventRecordIds: [] });
      }
    }
    for (const rule of harness) {
      out.push({ ref: `rule:harness:${rule.kind}`,
        text: `harness ${rule.kind}: ${rule.summary}`,
        slice: "rules", disclosure: "text", authoredBy: "code",
        sourceEventRecordIds: [] });
    }
    return Object.freeze(out);
  };
  return { ok: true, provider };
}
