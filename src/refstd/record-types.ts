export type RefstdErrorCode =
  | "refstd-record-duplicate"
  | "refstd-record-invalid"
  | "refstd-grammar-missing-type"
  | "refstd-grammar-invalid";

export interface RefstdFailure {
  readonly ok: false;
  readonly code: RefstdErrorCode;
  readonly message: string;
  readonly path?: string;
}

export type RefstdResult<T> =
  | { readonly ok: true; readonly value: T }
  | RefstdFailure;

export function fail(
  code: RefstdErrorCode,
  message: string,
  path?: string,
): RefstdFailure {
  return path === undefined
    ? { ok: false, code, message }
    : { ok: false, code, message, path };
}

export type TypeContent = "simple" | "simple-content" | "element-only" | "empty";
export type CompositorModel = "sequence" | "choice" | "all";
export type AttributeUse = "optional" | "prohibited" | "required";

export interface TypeRecord {
  readonly kind: "type";
  readonly path: string;
  readonly content: TypeContent;
  readonly datatype: string;
}

export interface CompositorRecord {
  readonly kind: "compositor";
  readonly path: string;
  readonly model: CompositorModel;
  readonly min: number;
  readonly max: number | "unbounded";
}

export interface ElementRecord {
  readonly kind: "element";
  readonly path: string;
  readonly name: string;
  readonly min: number | "";
  readonly max: number | "unbounded" | "";
  readonly type: string;
  readonly nillable: boolean;
  readonly default?: string | null;
  readonly fixed?: string | null;
}

export interface AttributeRecord {
  readonly kind: "attribute";
  readonly path: string;
  readonly name: string;
  readonly use: AttributeUse | "";
  readonly type: string;
  readonly default?: string | null;
  readonly fixed?: string | null;
}

export interface EnumValueRecord {
  readonly kind: "enum-value";
  readonly path: string;
  readonly value: string;
}

export type DeclarationRecord =
  | TypeRecord
  | CompositorRecord
  | ElementRecord
  | AttributeRecord
  | EnumValueRecord;

export const TYPE_CONTENTS = new Set<string>([
  "simple",
  "simple-content",
  "element-only",
  "empty",
]);
export const COMPOSITOR_MODELS = new Set<string>(["sequence", "choice", "all"]);
export const ATTRIBUTE_USES = new Set<string>([
  "optional",
  "prohibited",
  "required",
]);
