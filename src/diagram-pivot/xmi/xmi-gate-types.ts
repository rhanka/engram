// engram.sparx-bridge/0.1 — shared XMI gate profile naming (lot M6).
// The gate runs one synthetic corpus per profile; the profile keys name the
// fixture directories, the ids name the pivot profiles.
import { ERD_PROFILE_ID } from "../erd-profile.js";

export type XmiGateProfile = "archimate" | "erd";

export const XMI_GATE_PROFILES: readonly XmiGateProfile[] = Object.freeze(["archimate", "erd"]);

export const XMI_PROFILE_ID: Readonly<Record<XmiGateProfile, string>> = Object.freeze({
  archimate: "archimate@2",
  erd: ERD_PROFILE_ID,
});
