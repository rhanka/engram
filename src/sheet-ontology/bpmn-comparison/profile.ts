// §1/§3.2: the comparison variant runs on the exact pinned draft profile
// `bpmn@2` — the pin row of NATIVE_DIAGRAM_PROFILE_PINS, never a literal digest.
import { BPMN_PROFILE_ID_0_3_0 } from "../../bpmn-profile/pins-constants.js";
import { NATIVE_DIAGRAM_PROFILE_PINS, NATIVE_EXACT_PINS_0XY } from "../metamodel-pins.js";
import { PROFILE_REF } from "./record-keys.js";
import type { NativeProfilePin } from "../types.js";

/** The single pin lot 1 may integrate; a missing pin is an initialisation failure. */
export function comparisonProfile(current = false): NativeProfilePin {
  const profile = current ? BPMN_PROFILE_ID_0_3_0 : PROFILE_REF;
  const pin = (current ? NATIVE_EXACT_PINS_0XY : NATIVE_DIAGRAM_PROFILE_PINS).find(candidate => candidate.profileId === profile);
  if (pin === undefined) throw new Error(`bpmn-comparison: no native pin for ${PROFILE_REF}`);
  return pin;
}
