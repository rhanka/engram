// engram.codec-port/0.1 — request, descriptor, baseline and report shapes.
// Design: NOTE-diagram-pivot.r5.md §4 amending NOTE-diagram-pivot.r4.md §4.
// Every field is readonly. Host §3 is not readable in this tree (design source
// gap): the Host* declarations are the port's minimal resolution, 0.x, to be
// reconciled with the host kit at E3.
import type { CodecDiagnosticCode, CodecDiagnosticEntry, DiagnosticKind } from "./codes.js";

export type CodecDirection = "import" | "export";
export const CODEC_DIRECTIONS = Object.freeze(["import", "export"] as const);

export type PivotClass = "full" | "partial" | "none";
export const PIVOT_CLASSES = Object.freeze(["full", "partial", "none"] as const);

export type GraphicalClass = "native" | "unverified" | "picture";
export const GRAPHICAL_CLASSES = Object.freeze(["native", "unverified", "picture"] as const);

export type CreateCapability = "idempotent" | "adopt-only";
export const CREATE_CAPABILITIES = Object.freeze(["idempotent", "adopt-only"] as const);

export const FIT_CLASSES = Object.freeze(["not-applicable", "estimated", "qualified"] as const);
export type FitClass = (typeof FIT_CLASSES)[number];
export type DispositionState = "planned" | "verified" | "missing";

export const APPROXIMATION_KINDS = Object.freeze([
  "notation-collision",
  "end-approximated",
  "route-approximated",
  "icon-dropped",
  "style-dropped",
] as const);
export type ApproximationKind = (typeof APPROXIMATION_KINDS)[number];

export interface HostDescriptor {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly contract: string;
  readonly directions: readonly CodecDirection[];
}

export interface HostDiagnostic {
  readonly kind: DiagnosticKind;
  readonly code: CodecDiagnosticCode;
  readonly message: string;
  readonly path?: string;
}

export interface HostFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export interface HostRequest {
  readonly codec: string;
  readonly strict?: boolean;
  readonly diagrams: unknown;
}

export interface CodecDescriptor extends HostDescriptor {
  readonly needsShapes: boolean;
  readonly pivot: PivotClass;
  readonly graphical: GraphicalClass;
  /** Absent for a file codec (r5 §4). */
  readonly create?: CreateCapability;
  /** r5 §2.7: a repeat is refused by a codec declaring false. */
  readonly repeats: boolean;
  /** Erratum M1.1: statuses read as definitive `failed`; never 408/409/425/429/5xx. */
  readonly rejects?: readonly number[];
}

/** One occurrence address, ranked by the canonical view layer (r5 §2.3). */
export interface Rank {
  readonly recordRef: string;
  readonly live: readonly number[];
  readonly highWater: number;
}

export interface DiagramInput {
  readonly envelope: unknown;
  readonly ranks: readonly Rank[];
  readonly frame: string;
  readonly shapes?: unknown;
}

export type ThemePin = Readonly<{ id: string; version: string; contentDigest: string }>;
export type CompositionPin = Readonly<{ id: string; version: number; contentDigest: string }>;

interface DeckInputs {
  readonly themePin: ThemePin;
  readonly compositionPin: CompositionPin;
  readonly composition: { readonly pages: readonly import("./composition-read.js").CompositionPage[] };
  readonly locale: "fr" | "en";
}

export interface CodecRequest extends Omit<HostRequest, "diagrams">, Partial<DeckInputs> {
  readonly diagrams: Readonly<Record<string, DiagramInput>>;
  /** The prior state of the lineage (r5 §4): its bindings are reused. */
  readonly state?: CodecState;
}

export type PptxRequest = CodecRequest & DeckInputs & {
  readonly codec: "pptx";
  readonly diagrams: Readonly<Record<string, DiagramInput & { readonly shapes: unknown }>>;
};

export interface Baseline {
  readonly sectionId: string;
  readonly viewId: string;
  readonly documentDigest: string;
  readonly projectionDigest: string;
  readonly semanticDigest: string;
  readonly viewDigest: string;
}

/** The change list carries the verified texts beside their digests (r5 §4). */
export interface BaselineBytes extends Baseline {
  readonly semantic: string;
  readonly view: string;
}

export interface CodecState {
  readonly codec: string;
  readonly version: string;
  readonly payload: string;
  readonly digest: string;
}

type WithMessage<E> = E extends CodecDiagnosticEntry
  ? E & { readonly message: string; readonly path?: string; readonly key?: string }
  : never;

/** A published diagnostic: its code fixes its kind, in the type and at run time. */
export type CodecDiagnostic = WithMessage<CodecDiagnosticEntry>;

export type Diags = readonly CodecDiagnostic[];
export type Refused = { readonly status: "refused"; readonly diagnostics: Diags };

export interface Disposition {
  readonly sectionId: string;
  readonly key: string;
  readonly approximations: readonly ApproximationKind[];
  readonly state: DispositionState;
}

export interface CodecReport {
  readonly formalPivot: PivotClass;
  readonly fit: FitClass;
  readonly dispositions: readonly Disposition[];
}
