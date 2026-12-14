export type DatatypeErrorCode =
  | "refstd-datatype-unsupported"
  | "refstd-facet-unsupported"
  | "refstd-datatype-invalid"
  | "refstd-lexical-invalid";

export type FacetRefusalReason =
  | "unknown"
  | "not-carried"
  | "pattern-untranslatable"
  | "pattern-rewritten"
  | "widened"
  | "inconsistent";

export interface DatatypeFailure {
  readonly ok: false;
  readonly code: DatatypeErrorCode;
  readonly message: string;
  readonly typePath?: string;
  readonly facet?: string;
  readonly reason?: FacetRefusalReason;
}

export type DatatypeResult<T> = { readonly ok: true; readonly value: T } | DatatypeFailure;
export type WhiteSpaceMode = "preserve" | "replace" | "collapse";

export interface FacetDecl {
  readonly name: string;
  readonly value: string;
  readonly fixed?: boolean;
}

export interface DatatypeStep {
  readonly typePath?: string;
  readonly facets?: readonly FacetDecl[];
  readonly enumValues?: readonly string[];
  readonly nsBindings?: Readonly<Record<string, string>>;
}

export interface DatatypeSpec {
  readonly typePath?: string;
  readonly base: string;
  readonly steps?: readonly DatatypeStep[];
  readonly hasDefaultOrFixed?: boolean;
}

export interface TypeNodeDef {
  readonly path: string;
  readonly base: string;
  readonly facets?: readonly FacetDecl[];
  readonly enumValues?: readonly string[];
  readonly nsBindings?: Readonly<Record<string, string>>;
  readonly hasDefaultOrFixed?: boolean;
}

export interface EffectiveFacets {
  readonly whiteSpace: WhiteSpaceMode;
  readonly patternGroups?: readonly (readonly string[])[];
  readonly length?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly totalDigits?: number;
  readonly fractionDigits?: number;
  readonly minInclusive?: string;
  readonly minExclusive?: string;
  readonly maxInclusive?: string;
  readonly maxExclusive?: string;
  readonly enumeration?: readonly string[];
}

export interface CanonicalDatatype {
  readonly base: string;
  readonly facets: EffectiveFacets;
}

export interface DatatypeOptions {
  readonly nsBindings?: Readonly<Record<string, string>>;
  readonly typePath?: string;
  readonly kind?: "default" | "fixed";
  readonly enumValues?: readonly string[];
}

export function dtFail(
  code: DatatypeErrorCode,
  message: string,
  extra?: { typePath?: string; facet?: string; reason?: FacetRefusalReason },
): DatatypeFailure {
  return {
    ok: false,
    code,
    message,
    ...(extra?.typePath !== undefined ? { typePath: extra.typePath } : {}),
    ...(extra?.facet !== undefined ? { facet: extra.facet } : {}),
    ...(extra?.reason !== undefined ? { reason: extra.reason } : {}),
  };
}
