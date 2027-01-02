import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";

const f4Pin = {
  id: "openerp",
  version: "2",
  contentDigest: "da41330ae7318fc723982e7a0e855376cef742a2431259d00b9ec0b8c3b81837",
};
const f4Predecessor = {
  schema: "engram.profile-bundle/v1",
  digest: "f46c89554b3ed0daf51689bbec7bd70fa8333e26039ed127b63f455b4adea750",
};
const f4Digest = "9b75b7248cdcbf76c3479ff238201c543e44a10e96be8d254cce15489e1a5c1b";

const openerpReplayDigest = "be6df9eb10951b6aff43b99f97af1c780f388e5942b9c1150ff7e2f5879a5d4f";

/** Temporary verification boundary for the frozen OpenERP proofs. */
export function verifyRetiredDiagram(
  purpose: "f4-profile-bundle" | "p1-7-openerp",
  evidence: {
    readonly pin: unknown;
    readonly predecessor: unknown;
    readonly schema?: unknown;
    readonly profilePin?: unknown;
  } | { readonly profile: unknown; readonly record: unknown },
): boolean {
  if (purpose === "p1-7-openerp") return digestOfPreimage(evidence) === openerpReplayDigest;
  if (!("pin" in evidence) ||
      canonicalBytes(evidence.pin) !== canonicalBytes(f4Pin) ||
      canonicalBytes(evidence.predecessor) !== canonicalBytes(f4Predecessor)) return false;
  if (evidence.schema === undefined) return true;
  const metadata = {
    schema: evidence.schema,
    profilePin: evidence.profilePin,
    predecessor: evidence.predecessor,
  };
  return digestOfPreimage(metadata) === f4Digest;
}
