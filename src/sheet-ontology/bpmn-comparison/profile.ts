// §1/§3.2: the comparison variant runs on the exact pinned draft profile
// `bpmn@2` — the pin row of NATIVE_DIAGRAM_PROFILE_PINS, never a literal digest.
import { NATIVE_DIAGRAM_PROFILE_PINS } from "../metamodel-pins.js";
import { PROFILE_REF } from "./record-keys.js";
import type { NativeProfilePin } from "../types.js";

/** The single pin lot 1 may integrate; a missing pin is an initialisation failure. */
export function comparisonProfile(): NativeProfilePin {
  const pin = NATIVE_DIAGRAM_PROFILE_PINS.find((candidate) => candidate.profileId === PROFILE_REF);
  if (pin === undefined) throw new Error(`bpmn-comparison: no native pin for ${PROFILE_REF}`);
  return pin;
}
