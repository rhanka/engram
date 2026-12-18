import { deepFreeze, refuse } from "../../src/diagram-pivot/check-internal.js";
import { checkRequest } from "../../src/diagram-pivot/request.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import type { Pptx } from "../../src/diagram-pivot/pptx/contracts.js";
import { makeDeckRequest } from "../../src/diagram-pivot/pptx/deck-request.js";
import { makeExtract } from "../../src/diagram-pivot/pptx/extract.js";
import type { Project } from "../../src/diagram-pivot/pptx/read-custom.js";
import type { ThemeRegistry } from "../../src/diagram-pivot/pptx/theme-profile.js";
import type { ReadVariantShapes } from "../../src/diagram-pivot/pptx/variant.js";
import { makeEncode } from "../../src/diagram-pivot/pptx/verify.js";
import { pin } from "./pptx-request-decks.js";

// Standalone test provider. Same id and version, distinct approved bodies.
// Neither the registry nor the prepared-placement reader needs the test runner.
export const aptos = {
  ...pin, contentDigest: "16d5a4d0814a34037d0f6e2c0e15b470781ed3f676194b6942ce314ee3eb5e06",
};
const rgb: Record<string, string> = {};
function bind(prefix: string, pairs: Record<string, [string, string]>) {
  return Object.fromEntries(Object.entries(pairs).map(([role, [token, colour]]) => {
    rgb[prefix + token] = colour;
    return [role, prefix + token];
  }));
}
const body = {
  id: "sent-tech.light", version: "0.1.0",
  source: { theme: "sent-tech", mode: "light", themes: "0.23.0", tokens: "0.22.0" },
  notationPin: { id: "diagram-notation", version: "2",
    contentDigest: "d8ea985f358cbbc74f8017af478a8c55310f3b9b3a737ecdcfde638b268b1483" },
  colours: bind("--st-semantic-", {
    dk1: ["text-primary", "0F172A"], lt1: ["surface-default", "FFFFFF"],
    dk2: ["text-secondary", "475569"], lt2: ["surface-subtle", "F8FAFC"],
    accent1: ["data-category1", "4E79A7"], accent2: ["data-category2", "F28E2B"],
    accent3: ["data-category3", "E15759"], accent4: ["data-category4", "76B7B2"],
    accent5: ["data-category5", "59A14F"], accent6: ["data-category6", "EDC948"],
    hlink: ["text-link", "0069A8"], folHlink: ["action-primaryHover", "003665"],
  }),
  layers: bind("--st-component-diagramArchimate-", {
    business: ["businessFill", "FEF4B9"], application: ["applicationFill", "D2EAFC"],
    technology: ["technologyFill", "CCF3CC"], physical: ["physicalFill", "D8ECD7"],
    motivation: ["motivationFill", "E7DAFC"], strategy: ["strategyFill", "F6E0C8"],
    implementation: ["implementationFill", "FDE2E2"], grouping: ["groupingFill", "F8FAFC"],
    location: ["locationFill", "F6E8DA"], junction: ["junctionFill", "FFFFFF"],
  }),
  rgb, fonts: { majorFont: "--st-font-display", minorFont: "--st-font-sans" },
};
function profile(display: string, sans: string) {
  return { ...body, faces: { "--st-font-display": display, "--st-font-sans": sans } };
}
export const registry = deepFreeze([
  { pin: { ...pin }, body: profile("Inter", "Inter") },
  { pin: aptos, body: profile("Aptos Display", "Aptos") },
] as const);

type Prepared = Extract<ReturnType<ReadVariantShapes>, { status: "ok" }>;
export const readVariantShapes: ReadVariantShapes = shapes => {
  const placement = shapes as Prepared["placement"] & Pick<Prepared, "themePin" | "claims">;
  return { status: "ok", placement, themePin: placement.themePin, claims: placement.claims };
};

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
