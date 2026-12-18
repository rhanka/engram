import { refuse } from "../../src/diagram-pivot/check-internal.js";
import { checkRequest } from "../../src/diagram-pivot/request.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import type { Pptx } from "../../src/diagram-pivot/pptx/contracts.js";
import { makeDeckRequest } from "../../src/diagram-pivot/pptx/deck-request.js";
import { makeExtract } from "../../src/diagram-pivot/pptx/extract.js";
import type { Project } from "../../src/diagram-pivot/pptx/read-custom.js";
import type { ThemeRegistry } from "../../src/diagram-pivot/pptx/theme-profile.js";
import type { ReadVariantShapes } from "../../src/diagram-pivot/pptx/variant.js";
import { makeEncode } from "../../src/diagram-pivot/pptx/verify.js";
import { readVariantShapes, registry } from "./pptx-packed-provider.js";

export { aptos, readVariantShapes, registry } from "./pptx-packed-provider.js";

export const encode = makeEncode(makeExtract(toPivot), "none", "deck.pptx");
type Options = {
  project?: Project; readVariantShapes?: ReadVariantShapes; registry?: ThemeRegistry; encode?: Pptx["encode"];
};

export function port(options: Options = {}) {
  const send = makeDeckRequest(options.project ?? toPivot, options.readVariantShapes ?? readVariantShapes,
    options.registry ?? registry, options.encode ?? encode);
  return (input: unknown) => {
    const checked = checkRequest(input);
    if (checked.status === "refused") return checked;
    if (!checked.composition) return refuse([{
      kind: "refused", code: "codec-unknown", path: "codec", message: "test port only supports PPTX",
    }]);
    return send(checked);
  };
}
