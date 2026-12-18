import { createHash } from "node:crypto";
import { z } from "zod";
import { issue, TogafRefusal } from "./diagnostics.js";

const policy = z.strictObject({
  guidancePolicy: z.enum(["prefer-same-level", "same-level-only"]).default("prefer-same-level"),
});
export type Policy = z.input<typeof policy>;
export type GuidancePolicy = z.output<typeof policy>["guidancePolicy"];

export function effectiveGuidancePolicy(input: Policy): GuidancePolicy {
  const result = policy.safeParse(input);
  if (!result.success) throw new TogafRefusal([issue("pack", 0, "togaf-pack-invalid")]);
  return result.data.guidancePolicy;
}

type MemberHashes = readonly [profile: string, semantics: string, archimate: string, discovery: string, readme: string];

/** §5 release digest over verified member hashes and the policy from that same semantics member. */
export function togafBundleDigest(nativeBundleDigest: string, hashes: MemberHashes, input: Policy): string {
  const pins = ["engram.togaf/0.1.0", nativeBundleDigest, ...hashes, effectiveGuidancePolicy(input)];
  return createHash("sha256").update(JSON.stringify(pins)).digest("hex");
}
