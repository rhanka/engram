import type { CodecDiagnostic, Refused } from "./port.js";
import { checkLedger } from "./ledger.js";
import type { LedgerEntry } from "./ledger.js";
import { countsOf, idOf } from "./report-keys.js";
import type { ExpectedKey, FoundKey, OCCURRENCE_OUTCOMES } from "./report-keys.js";

export interface RemoteFoundKey extends FoundKey {
  readonly foreignId: string;
}

/** The settled outcome of the operation responsible for an expected occurrence. */
export interface OccurrenceOutcome extends ExpectedKey {
  readonly outcome: (typeof OCCURRENCE_OUTCOMES)[number];
}

export interface RemoteEvidence {
  readonly found: readonly RemoteFoundKey[];
  readonly bindings: readonly LedgerEntry[];
  readonly outcomes: readonly OccurrenceOutcome[];
}

type RemoteVerification =
  | { readonly status: "ok"; readonly verified: ReadonlySet<string>; readonly diagnostics: readonly CodecDiagnostic[] }
  | Refused;

export function verifiedRemoteKeys(evidence: RemoteEvidence, expected: readonly ExpectedKey[]): RemoteVerification {
  const ledger = checkLedger(evidence.bindings);
  if (ledger.status === "refused") return ledger;
  const verified = new Set<string>();
  if (ledger.status === "unverified") return { status: "ok", verified, diagnostics: ledger.diagnostics };
  const liveByKey = new Map(ledger.entries.filter((entry) => !entry.retired).map((entry) => [entry.key, entry.foreignId]));
  const counts = countsOf(evidence.found);
  const expectedIds = new Set(expected.map((entry) => idOf(entry.sectionId, entry.key)));
  const completed = new Set(evidence.outcomes.filter((entry) => entry.outcome === "done")
    .map((entry) => idOf(entry.sectionId, entry.key)));
  const diagnostics: CodecDiagnostic[] = [];
  for (const entry of evidence.found) {
    const id = idOf(entry.sectionId, entry.key);
    if (!expectedIds.has(id) || counts.get(id) !== 1) continue;
    if (liveByKey.get(entry.key) !== entry.foreignId) {
      diagnostics.push({
        kind: "blocked",
        code: "codec-remote-drift",
        message: `the read's foreign object ${entry.foreignId} is not bound to ${entry.key}`,
        path: "found",
        key: entry.key,
      });
    } else if (completed.has(id)) {
      verified.add(id);
    }
  }
  return { status: "ok", verified, diagnostics };
}
