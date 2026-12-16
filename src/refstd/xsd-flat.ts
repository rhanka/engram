// The flat grammar lots N5b and N5c share: one tree per type, every reference
// already resolved, every path still relative. xsd-flatten builds it,
// xsd-records turns it into N5a declaration records.
import type { AttributeUse, CompositorModel, TypeContent } from "./record-types.js";

export type Max = number | "unbounded";

export interface FlatBody {
  readonly content: TypeContent;
  readonly datatype: string;
  readonly root: FlatParticle | null;
  readonly attributes: readonly FlatAttribute[];
  readonly enumValues: readonly string[];
}

export interface FlatCompositor {
  readonly kind: "compositor";
  readonly model: CompositorModel;
  readonly min: number;
  readonly max: Max;
  readonly children: readonly FlatParticle[];
}

export interface FlatElementParticle {
  readonly kind: "element";
  readonly name: string;
  readonly min: number;
  readonly max: Max;
  readonly type: string;
  readonly nillable: boolean;
  readonly default: string | null;
  readonly fixed: string | null;
  /** The anonymous type of this particle, owned by `<path>/type`; null when it cites an owner. */
  readonly body: FlatBody | null;
}

export type FlatParticle = FlatCompositor | FlatElementParticle;

export interface FlatAttribute {
  readonly name: string;
  readonly use: AttributeUse;
  readonly type: string;
  readonly default: string | null;
  readonly fixed: string | null;
  readonly body: FlatBody | null;
}

export interface FlatType extends FlatBody {
  /** `T{ns}name`, a named type. */
  readonly owner: string;
}

export interface FlatGlobal {
  /** `E{ns}name` or `A{ns}name`. */
  readonly owner: string;
  readonly kind: "element" | "attribute";
  readonly name: string;
  readonly type: string;
  readonly nillable: boolean;
  readonly default: string | null;
  readonly fixed: string | null;
  readonly body: FlatBody | null;
}

export interface FlatSchema {
  readonly types: readonly FlatType[];
  readonly globals: readonly FlatGlobal[];
  readonly namespaces: readonly string[];
}
