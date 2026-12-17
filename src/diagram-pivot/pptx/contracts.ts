// Private PPTX contracts, r2 with the r2.1 naming and allocation rules.
import type { PivotCarrier } from "../carrier-types.js";
import type { PivotDocument, PivotGeometry } from "../contract-fields.js";
import type { PivotPlacementValidation } from "../contract-geometry.js";
import type { DiffSection } from "../diff-baseline.js";
import type { LedgerEntry } from "../ledger.js";
import type { Observation } from "../observation.js";
import type { ApproximationKind, BaselineBytes, CodecState, Diags, Rank, Refused } from "../port.js";
import type { ImportResult } from "../port-change.js";
import type { ExportDone } from "../port-surface.js";
import type { FoundKey } from "../report-keys.js";
import type { XmlElement } from "../xml-read.js";
import type { InflateRaw } from "../zip-read.js";
import type { FitResult, Line, Metrics, Runs } from "./fit.js";
import type { Part, Size, Slide, ThemeSlots } from "./opc.js";
import type { PlacedText as TextSlice, TextShape } from "./text.js";
import type { Rect } from "./typography.js";

export type { FitResult, Line, Metrics, Part, Rect, Runs, Size, Slide, TextSlice, ThemeSlots };
export type By<T> = Readonly<Record<string, T>>;
export type Pair = readonly [number, number];
export type Colour = keyof ThemeSlots["colours"];
export type Style = Readonly<{
  sizeEMU: Size; theme: ThemeSlots; layerColours: By<string>; locale: "fr" | "en";
}>;

export type TextBox = TextSlice & { readonly metrics: Omit<Metrics, "boxEMU"> };
export type Heading = TextBox & Readonly<{ sectionId: string; kind: "heading"; level: number }>;
export type PlacedText = Heading | (TextBox & { readonly sectionId: string } & (
  | { readonly kind: "paragraph" }
  | Readonly<{ kind: "reference"; ref: string }>
  | Readonly<{ kind: "list-item"; itemIndex: number; level: number; listStyle: "ordered" | "bullet"; marker?: TextBox }>
));
export type Row = readonly TextBox[];
export type PlacedTable = Readonly<{
  kind: "table"; blockId: string; sectionId: string; rowRange: Pair; headers: Row; rows: readonly Row[]; boxEMU: Rect;
}>;
export type Slot = Readonly<{ kind: "diagram"; blockId: string; sectionId: string; frame: string; boxEMU: Rect }>;
export type PlacedFragment = PlacedText | PlacedTable | Slot;
export type Plan = readonly Readonly<{
  pageId: string; role: string; continuationIndex: number; slideKey: string;
  title?: Heading; fragments: readonly PlacedFragment[];
}>[];
export type Identity = Readonly<{ slideId: number; slideKey: string }>;

export type Side = "left" | "right" | "top" | "bottom";
export type ErdRow = Readonly<{ partId: string; box: Rect; sites: Readonly<Partial<Record<Side, number>>> }>;
export type ErdEnd = Readonly<{ partId: string; cardinality: "1" | "0..1" | "1..n" | "0..n"; markerBox: Rect }>;
export type Erd = Readonly<{ rows: By<readonly ErdRow[]>; ends: By<By<ErdEnd>> }>;
export type Placed = Readonly<{
  pivot: PivotDocument; viewId: string; frame: string; scene: Rect; geometry: PivotGeometry; sides: By<By<Side>>; erd?: Erd;
}>;
export type Context = Readonly<{ commitOid: string; label: string; kind: string }>;
export type Diagram = Placed & Readonly<{
  ranks: readonly Rank[]; source: Context & Readonly<{ semantic: string; view: string }>;
}>;

export type ShapeIds = Readonly<{
  keyOf: By<string>;
  /** Only primaries carry the bare engram-<key> name and [engram:<key>] alt. Helpers append their role. */
  primary: By<number>;
  /** Reserve one ID for every drawn edge, even when its label is omitted. */
  edgeLabels: By<number>;
  erdRows: By<By<number>>; erdMarkers: By<By<number>>; zones: By<number>;
}>;
export type Bindings = Identity & Readonly<{ slot: Slot; ids: ShapeIds; ledger: readonly LedgerEntry[] }>;
export type BoundCarrier = PivotCarrier & Required<Pick<PivotCarrier, "ledger" | "placements">>;
export type Affine = Readonly<{ scale: number; dx: number; dy: number }>;
export type Evidence = Readonly<{
  forward: Affine; inverse: Affine;
  writtenEMU: By<{ readonly box: Rect } | { readonly waypoints: readonly Pair[] }>;
  styles: By<string>; parents: By<string>; approximations: By<readonly ApproximationKind[]>;
}>;
export type Drawing = Evidence & { readonly objects: readonly XmlElement[] };
export type SectionRecord = Identity & Evidence & Readonly<{
  sectionId: string; slot: Slot; scene: Rect; ids: ShapeIds; erd?: Erd;
  context: Context; original: BaselineBytes; carrier: BoundCarrier;
}>;
export type TaggedDrawing = Pick<Slide, "objects" | "tagParts"> & { readonly record: SectionRecord };

export type ReadPart = Readonly<{ name: string; bytes: Uint8Array; contentType?: string; root?: XmlElement }>;
export type Relationships = ReadonlyMap<string, ReadonlyMap<string, Readonly<{ type: string; target: string }>>>;
export type PartGraph = Readonly<{
  status: "ok"; presentation: string; parts: ReadonlyMap<string, ReadPart>; relationships: Relationships;
  slides: readonly Readonly<{ id: number; relId: string; name: string }>[];
}>;
export type SectionRead = Readonly<{
  section: DiffSection & { readonly carrier: BoundCarrier }; original: BaselineBytes; observation: Observation;
  found: readonly FoundKey[]; quarantined: readonly string[]; diagnostics: Diags;
}>;
export type ExtractResult =
  | Readonly<{ status: "ok"; sections: readonly SectionRead[]; retired: readonly LedgerEntry[] }>
  | Readonly<{ status: "unverified" | "refused"; diagnostics: Diags }>;

export interface Pptx {
  fit(text: Runs, metrics: Metrics, legalOffsets: readonly number[]): FitResult;
  textShape(placed: TextSlice, metrics: Metrics, id: number, name?: string): TextShape;
  bind(slide: Identity, slot: Slot, diagram: Diagram, prior: readonly LedgerEntry[], reservedIds: ReadonlySet<number>):
    Bindings | Refused;
  render(slot: Slot, page: Placed, ids: ShapeIds, style: Style):
    Drawing | Refused | Exclude<PivotPlacementValidation, { status: "ok" }>;
  attach(drawing: Drawing, bindings: Bindings, diagram: Diagram): TaggedDrawing | Refused;
  sealCustomPart(records: readonly SectionRecord[], retired?: readonly LedgerEntry[]): Part | Refused;
  pack(sizeEMU: Size, theme: ThemeSlots, slides: readonly Slide[], custom?: Part): Uint8Array | Refused;
  readArchive(bytes: Uint8Array, inflateRaw?: InflateRaw): PartGraph | Refused;
  extract(graph: PartGraph): ExtractResult;
  changes(read: ExtractResult, prior?: CodecState): ImportResult;
  importFile(input: Readonly<{ codec: string; bytes: Uint8Array; state?: CodecState }>): ImportResult;
  encode(plan: Plan, diagrams: ReadonlyMap<string, Diagram>, style: Style, strict: boolean, prior?: CodecState):
    ExportDone | Refused;
}
