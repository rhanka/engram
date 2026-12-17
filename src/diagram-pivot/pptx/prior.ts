import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "../codes.js";
import { compareCodePoints } from "../order.js";
import type { CodecState } from "../port.js";
import { openState, type CodecStateBody } from "../state.js";
import type { ExtractResult } from "./contracts.js";
import { uncertain } from "./read-custom.js";

export const PPTX_STATE = { codec: "pptx", version: "0.1.0" } as const;
type Deck = Extract<ExtractResult, { status: "ok" }>;

/** Original headers describe the source texts. P5's compact digests belong only to its section. */
export function stateBody({ sections, retired }: Deck): CodecStateBody {
  const baselines = sections.map(({ original: { semantic, view, ...header } }) => header)
    .sort((a, b) => compareCodePoints(a.sectionId, b.sectionId));
  const bindings = [...sections.flatMap(({ section }) => section.carrier.ledger), ...retired]
    .sort((a, b) => compareCodePoints(a.foreignId, b.foreignId));
  const recordBindings = Object.fromEntries(bindings.map(row => [row.foreignId, row.recordRef]));
  return { format: CODEC_STATE_FORMAT, keys: [], baselines, bindings, recordBindings };
}

export function checkPrior(read: ExtractResult, prior: CodecState) {
  const opened = openState(prior, PPTX_STATE);
  if (opened.status !== "ok") return opened;
  if (read.status !== "ok") return undefined;
  const expected = stateBody(read);
  for (const field of ["baselines", "bindings", "recordBindings"] as const) {
    if (canonicalBytes(opened.body[field]) !== canonicalBytes(expected[field])) {
      return uncertain("state.payload." + field, "the prior " + field + " disagree with the sealed PPTX deck");
    }
  }
  return undefined;
}
