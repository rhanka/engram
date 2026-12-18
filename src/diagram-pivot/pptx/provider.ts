// The production registry stays empty until the approved profiles and pinned
// variant contract arrive. Isolated qualification builds replace this module.
import { refuse } from "../check-internal.js";
import type { ThemeRegistry } from "./theme-profile.js";
import type { ReadVariantShapes } from "./variant.js";

export const registry: ThemeRegistry = Object.freeze([]);
export const readVariantShapes: ReadVariantShapes = () => refuse([{
  kind: "refused", code: "codec-contract-unsupported", path: "shapes",
  message: "no approved PPTX variant contract",
}]);
