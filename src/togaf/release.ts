import { deepFreeze } from "../ontology-profile.js";
import {
  buildProfileVersionIndex, type ProfileVersionIndex, type ProfileVersionRegistration,
} from "../profile-version-index.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { parseFormatVersion } from "../sheet-ontology/format-version.js";
import { TOGAF_REF } from "./assets.js";
import { verifyTogafPack, type TogafTrust } from "./verify.js";

type Claim = Parameters<ProfileVersionIndex["resolve"]>[0];
type IndexCode = Extract<ReturnType<ProfileVersionIndex["resolve"]>, { ok: false }>["code"];

export class TogafIndexRefusal extends LinkedRefusal {
  constructor(readonly nativeCode: IndexCode) { super("invalid_input"); }
}

/** Other registrations participate in conflict and lineage checks, never in release admission. */
export function resolveTogafRelease(
  trust: TogafTrust, claim: Claim, registrations: readonly ProfileVersionRegistration[] = [],
) {
  const { authored, release } = verifyTogafPack(trust);
  const pin = { namespace: "engram", ref: TOGAF_REF, digest: release.pins.nativeDigest };
  let built: ReturnType<typeof buildProfileVersionIndex>;
  try {
    built = buildProfileVersionIndex([{ pin, profile: authored }, ...registrations]);
  } catch { throw new TogafIndexRefusal("invalid-profile"); }
  if (!built.ok) throw new TogafIndexRefusal(built.code);

  let request: Claim;
  let version: ReturnType<typeof parseFormatVersion>;
  try {
    const { ref, namespace, digest } = claim;
    request = { ref, namespace, digest };
    version = parseFormatVersion(/^[a-z][a-z0-9-]{0,63}@(.+)$/.exec(ref)?.[1] ?? "");
  } catch { throw new TogafIndexRefusal("invalid-ref"); }
  if (!version.ok || version.tuple[0] !== 0) throw new TogafIndexRefusal("invalid-ref");
  const resolved = built.index.resolve(request);
  if (!resolved.ok) throw new TogafIndexRefusal(resolved.code);
  if (request.namespace === undefined) throw new TogafIndexRefusal("invalid-ref");
  if (resolved.entry.pin.namespace !== pin.namespace) throw new TogafIndexRefusal("namespace-mismatch");
  if (resolved.entry.pin.ref !== pin.ref) throw new TogafIndexRefusal("unknown-ref");
  return deepFreeze({ ...release, entry: resolved.entry });
}
