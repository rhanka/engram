/** L4 row shapes mirroring profiles/manufactured/0.1.0/profile.yaml (decimal as canonical string). */

import type { Criticality, VerificationMethod } from "./requirements.js";

export type ItemKind = "part" | "assembly" | "material" | "consumable" | "tool";
export type MakeOrBuy = "make" | "buy" | "make-or-buy" | "unknown";
export type LineScope = "design" | "manufacturing-only";
export type FeatureKind = "form" | "function";
export type JoinMode = "screw" | "stud-interlock" | "snap-fit" | "press-fit" | "magnet"
  | "adhesive" | "solder" | "plug" | "axle" | "other";
export type Mobility = "fixed" | "revolute" | "prismatic" | "free";
export type WorkCentreKind = "enterprise" | "site" | "area" | "work-center" | "production-line"
  | "process-cell" | "work-unit" | "work-cell" | "other";
export type OperationKind = "install" | "remove" | "inspect" | "adjust" | "test" | "other";
export type OccurrenceRole = "install" | "remove" | "inspect";
export type InterfaceEffect = "make" | "break" | "check";
export type AnnotationKind = "note" | "warning" | "caution" | "callout";

export interface ItemRow {
  readonly id: string; readonly label: string; readonly partNumber: string;
  readonly revision: string; readonly itemKind: ItemKind; readonly makeOrBuy: MakeOrBuy;
}
export interface ItemKindRef { readonly id: string; readonly itemKind: ItemKind }
export interface AssemblyPlanRow {
  readonly id: string; readonly assemblyItemId: string;
  readonly configurationId: string | null; readonly label: string;
}
export interface OperationRow {
  readonly id: string; readonly planId: string; readonly sequence: number;
  readonly operationKind: OperationKind; readonly label: string; readonly instruction: string;
  readonly durationMinutes: string | null; readonly operators: number; readonly skill: string | null;
  readonly workCentreId: string | null; readonly yieldsItemId: string | null;
}
export interface WorkCentreRow {
  readonly id: string; readonly label: string; readonly kind: WorkCentreKind;
  readonly parentWorkCentreId: string | null;
}
export interface FeatureRow {
  readonly id: string; readonly itemId: string; readonly code: string;
  readonly featureKind: FeatureKind; readonly featureClass: string; readonly label: string;
}
export interface InterfaceRow {
  readonly id: string; readonly assemblyItemId: string;
  readonly aOccurrenceId: string; readonly bOccurrenceId: string;
  readonly aFeatureId: string | null; readonly bFeatureId: string | null;
  readonly joinMode: JoinMode; readonly mobility: Mobility; readonly fastenerLineId: string | null;
}
export interface AnnotationRow {
  readonly id: string; readonly kind: AnnotationKind; readonly text: string;
  readonly operationId: string | null; readonly occurrenceId: string | null;
  readonly itemId: string | null; readonly featureId: string | null;
}
export interface PrecedesRow { readonly src: string; readonly dst: string }
export interface ActsOnRow { readonly src: string; readonly dst: string; readonly role: OccurrenceRole }
export interface ConsumesRow { readonly src: string; readonly dst: string; readonly quantity: string }
export interface ActsOnInterfaceRow { readonly src: string; readonly dst: string; readonly effect: InterfaceEffect }
export interface UsesToolRow { readonly src: string; readonly dst: string }
export interface VerifiesRow { readonly src: string; readonly dst: string }
export interface OperationEdges {
  readonly actsOn?: readonly ActsOnRow[];
  readonly consumes?: readonly ConsumesRow[];
  readonly actsOnInterface?: readonly ActsOnInterfaceRow[];
  readonly usesTool?: readonly UsesToolRow[];
}
export type { Criticality, VerificationMethod };
