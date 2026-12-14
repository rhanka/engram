// Closed option and result types for reference-standard@1 CLI (lot R8).
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { NormalizedOntologyProfile } from "../types.js";
import type { ReferenceReceipt } from "./check.js";
import type { GapOrganisationInput, RefstdGapReport } from "./gap.js";
import type { RegistrationManifest } from "./registration.js";

export const DEFAULT_RECEIPT_FILE = "receipt.json" as const;
export const DEFAULT_GAP_FILE = "gap-report.json" as const;
export const DEFAULT_ORG_FILE = "organisation.json" as const;

export interface RefstdBindCliOptions {
  readonly registrationDir: string;
  readonly profilePath?: string;
}

export interface RefstdCheckCliOptions extends RefstdBindCliOptions {
  readonly outPath?: string;
  readonly write?: boolean;
  readonly sliceNodeIds?: readonly string[];
}

export interface RefstdGapCliOptions extends RefstdBindCliOptions {
  readonly orgPath?: string;
  readonly organisation?: GapOrganisationInput;
  readonly receiptPath?: string;
  readonly outPath?: string;
  readonly write?: boolean;
  readonly reviewedAbsentRefIds?: readonly string[];
  readonly reviewedRefIds?: readonly string[];
  readonly reviewedRefLayerIds?: readonly string[];
}

export type RefstdCliResult =
  | {
      readonly ok: true;
      readonly command: "bind";
      readonly exitCode: 0;
      readonly registrationDir: string;
      readonly manifest: RegistrationManifest;
      readonly profileHash: string;
      readonly boundProfile: NormalizedOntologyProfile;
    }
  | {
      readonly ok: true;
      readonly command: "check";
      readonly exitCode: 0;
      readonly registrationDir: string;
      readonly profileHash: string;
      readonly receipt: ReferenceReceipt;
      readonly outputPath?: string;
    }
  | {
      readonly ok: true;
      readonly command: "gap";
      readonly exitCode: 0;
      readonly registrationDir: string;
      readonly profileHash: string;
      readonly gap: RefstdGapReport;
      readonly canonicalBytes: string;
      readonly outputPath?: string;
    }
  | {
      readonly ok: false;
      readonly command: "bind" | "check" | "gap" | "cli";
      readonly exitCode: 1;
      readonly diagnostics: readonly EngramDiagnostic[];
    };
