// F2: governance dispatch — the legacy /1 policy keeps its historical rules, the canonical 0.1.0 policy is read under
// the restricted grammar, and its profile pin is exact to PATCH and digest, so a same-major coordinate never falls back.
import { expect, it } from "vitest";
import { CANONICAL_DATA_GOVERNANCE_FORMAT, DATA_GOVERNANCE_FORMAT, canonicalDataGovernanceFormat, checkGovernanceVersion, sealModelGovernance, validateModelGovernance } from "../src/model-governance.js";
import { CANONICAL_DATA_MODEL_FORMAT } from "../src/model-schemas.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import type { OntologyProfile } from "../src/types.js";
import legacyGovernance from "./fixtures/g0-users-governance-v2.json";
import legacyProfile from "./fixtures/g0-openerp-users-model.json";

const STALE = "21684a38e6c3979937f53a286b275971f3ccda431c299078c0e8715a9240e50e";
const asProfile = (value: unknown) => value as OntologyProfile;
const canonicalProfile = () => structuredClone({ ...legacyProfile, version: "0.1.0", data_model: { ...legacyProfile.data_model, format: CANONICAL_DATA_MODEL_FORMAT } });
const canonicalDigest = () => normalizeOntologyProfile(asProfile(canonicalProfile())).profile_hash;
const policy = (format: string, version: string, pinVersion: string, digest = canonicalDigest()) => structuredClone({
  ...legacyGovernance, format, version,
  profile: { namespace: "example", pin: { id: "openerp-users-example", version: pinVersion, contentDigest: digest } },
});
const canonicalPolicy = (pinVersion = "0.1.0", digest?: string) => policy(CANONICAL_DATA_GOVERNANCE_FORMAT, "0.1.0", pinVersion, digest);
const LEGACY_PIN = { id: "openerp-users-example", version: "2", contentDigest: STALE };
const expected = () => ({ id: "openerp-users-example", version: "0.1.0", contentDigest: canonicalDigest() });

// Frozen pre-F2 goldens: the pre-F2 module (commit before F2) sealing the legacy pair, captured verbatim — the legacy
// serialization and its hash preimage must stay byte-identical, not merely "still valid".
const LEGACY_SEALED_BYTES = `{"entities":{"organizations":{"cdc":{"include":false},"columns":{"id":{"pii":{"category":"none"}}},"tenantScope":{"kind":"tenant","tenant":"id"}},"users":{"cdc":{"include":true},"columns":{"created_at":{"erasure":"delete","pii":{"category":"personal"},"retention":"account"},"display_name":{"erasure":"delete","pii":{"category":"identifier"},"retention":"account"},"email":{"erasure":"delete","pii":{"category":"contact"},"retention":"account"},"id":{"erasure":"delete","pii":{"category":"identifier"},"retention":"account"},"last_login_at":{"erasure":"delete","pii":{"category":"personal"},"retention":"account"},"mfa_state":{"erasure":"delete","pii":{"category":"authentication"},"retention":"account"},"organization_id":{"pii":{"category":"none"}},"password_hash":{"erasure":"delete","pii":{"category":"authentication"},"retention":"account"},"preferred_locale":{"erasure":"delete","pii":{"category":"personal"},"retention":"account"},"status":{"erasure":"delete","pii":{"category":"personal"},"retention":"account"},"updated_at":{"erasure":"delete","pii":{"category":"personal"},"retention":"account"}},"indexes":[{"fields":["organization_id","status"],"kind":"btree"}],"partitionBy":["organization_id"],"physical":{"columns":{"display_name":"label"},"schema":"identity_data","table":"accounts"},"retention":{"account":{"days":365,"from":"updated_at"}},"sortBy":[{"direction":"desc","field":"created_at"},{"direction":"asc","field":"id"}],"tenantScope":{"kind":"tenant","tenant":"organization_id"}}},"format":"engram.data-governance/1","id":"users-governance","namespace":"example","profile":{"namespace":"example","pin":{"contentDigest":"21684a38e6c3979937f53a286b275971f3ccda431c299078c0e8715a9240e50e","id":"openerp-users-example","version":"2"}},"version":"2"}`;
const LEGACY_SEALED_DIGEST = "649b23132c5400ad11f5a92596057830daa2e5fdfee9258a3a54dc516d0da8d0";

it("keeps the legacy pair admitted under its historical grammar", () => {
  expect(validateModelGovernance(asProfile(legacyProfile), legacyGovernance)).toEqual([]);
  const sealed = sealModelGovernance(asProfile(legacyProfile), legacyGovernance);
  expect(sealed.pin.pin.version).toBe("2");
  expect([sealed.bytes, sealed.digest]).toEqual([LEGACY_SEALED_BYTES, LEGACY_SEALED_DIGEST]);
});

it("admits canonical governance beside a canonical profile", () => {
  expect(validateModelGovernance(asProfile(canonicalProfile()), canonicalPolicy())).toEqual([]);
  const sealed = sealModelGovernance(asProfile(canonicalProfile()), canonicalPolicy());
  expect([sealed.pin.pin.version, sealed.pin.pin.contentDigest]).toEqual(["0.1.0", sealed.digest]);
  expect(sealed.bytes).toContain(`"format":"${CANONICAL_DATA_GOVERNANCE_FORMAT}"`);
});

it("maps the legacy governance format onto its canonical coordinate", () => {
  expect(canonicalDataGovernanceFormat(DATA_GOVERNANCE_FORMAT)).toBe(CANONICAL_DATA_GOVERNANCE_FORMAT);
  expect(canonicalDataGovernanceFormat(CANONICAL_DATA_GOVERNANCE_FORMAT)).toBe(CANONICAL_DATA_GOVERNANCE_FORMAT);
  expect([canonicalDataGovernanceFormat("engram.data-governance/2"), canonicalDataGovernanceFormat("engram.data-governance/1.0.0")]).toEqual([undefined, undefined]);
});

it("reads the version and the pin by the grammar their own format selects", () => {
  expect([checkGovernanceVersion(legacyGovernance), checkGovernanceVersion(canonicalPolicy())]).toEqual([undefined, undefined]);
  expect(checkGovernanceVersion(policy(CANONICAL_DATA_GOVERNANCE_FORMAT, "2", "0.1.0"))).toBe("version-grammar");
  expect(checkGovernanceVersion(policy(CANONICAL_DATA_GOVERNANCE_FORMAT, "0.1.0", "0.1.1"))).toBe("pin-coordinate");
  expect(checkGovernanceVersion(policy(CANONICAL_DATA_GOVERNANCE_FORMAT, "0.1.0", "^0.1.0"))).toBe("pin-coordinate");
  expect(checkGovernanceVersion({ ...canonicalPolicy(), format: "engram.data-governance/2" })).toBe("unknown-format");
});

it("refuses a same-major PATCH or a foreign digest, never a same-major fallback", () => {
  expect(checkGovernanceVersion(policy(DATA_GOVERNANCE_FORMAT, "2", "2.0.1", STALE), LEGACY_PIN)).toBe("pin-version-mismatch");
  expect(() => sealModelGovernance(asProfile(legacyProfile), policy(DATA_GOVERNANCE_FORMAT, "2", "2.0.1", STALE))).toThrow("profile.pin.version");
  expect(checkGovernanceVersion(canonicalPolicy("0.1.0", STALE), expected())).toBe("pin-digest-mismatch");
  expect(() => sealModelGovernance(asProfile(canonicalProfile()), canonicalPolicy("0.1.0", STALE))).toThrow("profile.pin.contentDigest");
  expect(validateModelGovernance(asProfile(canonicalProfile()), canonicalPolicy("0.1.1")).some((e) => e.startsWith("profile.pin.version"))).toBe(true);
});

it("refuses a pin that names a foreign profile, by code and by sealing", () => {
  const foreign = canonicalPolicy(); foreign.profile.pin.id = "openerp-accounts-example";
  expect(checkGovernanceVersion(foreign, expected())).toBe("pin-id-mismatch");
  expect(legacyProfile.id).toBe(expected().id);
  expect(() => sealModelGovernance(asProfile(canonicalProfile()), foreign)).toThrow("profile.pin.id");
});
