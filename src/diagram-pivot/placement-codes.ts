// Closed placement diagnostics for the 0.2.0 pivot validator.
export const PLACEMENT_CODE_KINDS = Object.freeze({
  "codec-placement-non-finite": "refused",
  "codec-placement-negative-size": "refused",
  "codec-placement-degenerate-size": "refused",
  "codec-placement-route-short": "refused",
  "codec-placement-unknown-view": "refused",
  "codec-placement-unknown-occurrence": "refused",
  "codec-placement-wrong-kind": "refused",
  "codec-placement-duplicate": "refused",
  "codec-placement-provenance-missing": "refused",
  "codec-placement-outside-parent": "unverified",
} as const);

type PlacementCode = keyof typeof PLACEMENT_CODE_KINDS;
type RefusalCode = Exclude<PlacementCode, "codec-placement-outside-parent">;
export type PlacementRefusal = {
  readonly kind: (typeof PLACEMENT_CODE_KINDS)[RefusalCode];
  readonly code: RefusalCode;
  readonly path: string;
  readonly message: string;
};
export interface PlacementFlag {
  readonly kind: (typeof PLACEMENT_CODE_KINDS)["codec-placement-outside-parent"];
  readonly code: "codec-placement-outside-parent";
  readonly path: string;
  readonly message: string;
  readonly key: string;
  readonly parent: string;
  readonly overflow: Readonly<Record<"left" | "top" | "right" | "bottom", number>>;
}

export function placementRefusal(code: RefusalCode, path: string, message: string): PlacementRefusal {
  return { kind: PLACEMENT_CODE_KINDS[code], code, path, message };
}
