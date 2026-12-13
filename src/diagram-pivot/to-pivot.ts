// engram.diagram-pivot/0.1.0 — `toPivot`, the one-way projection (P2).
// A pure function of the §7.2 `semanticSubgraph` and `viewDocument`: never
// committed, never parsed back, no `fromPivot` (r2 §3 "Status"). The pivot is
// returned with its RFC 8785 text and its provenance trace, so a caller can
// check that every pivot leaf names an input leaf (`project-leaves.ts`).
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { validatePivotDocument } from "./contract.js";
import { PIVOT_FORMAT } from "./contract-fields.js";
import type { PivotDocument, PivotSource, PivotSourceRef } from "./contract-fields.js";
import { invalid, refuse } from "./check-internal.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import { readProjectionInput } from "./project-input.js";
import { projectElements } from "./project-elements.js";
import type { ProfileSource } from "./project-elements.js";
import { projectProfiles, projectRelations } from "./project-semantic.js";
import { projectViews } from "./project-views.js";
import { TraceLog } from "./project-trace.js";
import type { TraceEntry } from "./project-trace.js";

export interface PivotProjection {
  readonly status: "ok";
  readonly pivot: PivotDocument;
  /** RFC 8785 text of `pivot`: a repeat run gives byte-equal output. */
  readonly bytes: string;
  /** Where each pivot leaf came from, sorted by path. */
  readonly trace: readonly TraceEntry[];
}

export type PivotProjectionResult = PivotProjection | Refused;

export function toPivot(envelope: unknown): PivotProjectionResult {
  const diagnostics: CodecDiagnostic[] = [];
  const input = readProjectionInput(envelope, diagnostics);
  if (!input) return refuse(diagnostics);

  const log = new TraceLog();
  const profiles: ProfileSource = new Map();
  const elements = projectElements(input, log, diagnostics, profiles);
  const relations = projectRelations(input, log, diagnostics, profiles);
  const views = projectViews(input, log, diagnostics);
  if (diagnostics.length > 0) return refuse(diagnostics);
  const profilePins = projectProfiles(input, log, profiles, diagnostics);
  if (diagnostics.length > 0) return refuse(diagnostics);

  const source: PivotSource = {
    entry: log.copy(["source", "entry"], ["pin", "sourcePin", "commitOid"], input.entry),
    fingerprint: log.copy(
      ["source", "fingerprint"], ["pin", "sourcePin", "sourceGraphDigestSha256"], input.fingerprint,
    ),
    documentId: log.copy(["source", "documentId"], ["semanticSubgraph", "documentId"], input.documentId),
    revision: log.stringified(["source", "revision"], ["semanticSubgraph", "revision"], String(input.revision)),
    references: log.empty(["source", "references"]) as readonly PivotSourceRef[],
  };
  const pivot: PivotDocument = {
    format: log.contract(["format"], PIVOT_FORMAT) as typeof PIVOT_FORMAT,
    source,
    profiles: profilePins,
    elements,
    relations,
    views,
    digests: {
      document: log.copy(
        ["digests", "document"], ["pin", "sourcePin", "sourceGraphDigestSha256"], input.documentDigest,
      ),
      projection: {
        [input.viewId]: log.copy(["digests", "projection", input.viewId], ["projectionDigestSha256"], input.projectionDigest),
      },
    },
  };
  const validated = validatePivotDocument(pivot);
  if (validated.status === "refused") return validated;
  const bytes = tryCanonicalBytes(pivot);
  if (bytes === null) return refuse([invalid("", "the projection is not RFC 8785 JSON")]);
  return { status: "ok", pivot, bytes, trace: log.entries() };
}
