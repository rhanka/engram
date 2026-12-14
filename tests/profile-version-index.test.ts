import { expect, it } from "vitest";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import { semanticProfileDigest } from "../src/ontology-guardian/digests.js";
import { buildProfileVersionIndex } from "../src/profile-version-index.js";
import type { OntologyProfile } from "../src/types.js";
import fixture from "./fixtures/g0-openerp-users-model.json";

const legacy = fixture as OntologyProfile;
const patch = { ...legacy, version: "2.3.4" };
const canonical = { ...legacy, version: "0.1.0", data_model: { ...legacy.data_model!, format: "engram.data-model/0.1.0" } } as const;
const pin = (profile: OntologyProfile) => ({
  namespace: "example", ref: `${profile.id}@${profile.version}`, digest: normalizeOntologyProfile(profile).profile_hash,
});
const baseRef = pin(legacy);
const exact = pin(canonical);
const entries = [{ pin: baseRef, profile: legacy }, { pin: pin(patch), profile: patch }, { pin: exact, profile: canonical, baseRef }];
const refused = (code: string) => ({ ok: false, code });

it("admits the canonical coordinate, exact predecessor and portable projection alongside both legacy spellings", () => {
  const result = buildProfileVersionIndex(entries);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const { index } = result;
  const found = index.resolve(exact);
  expect(found).toMatchObject({ ok: true, entry: { pin: exact, baseRef, projection: { version: "0.1.0", data_model: canonical.data_model } } });
  expect(index.resolve({ ref: baseRef.ref })).toMatchObject({ ok: true, entry: { pin: { digest: "21684a38e6c3979937f53a286b275971f3ccda431c299078c0e8715a9240e50e" } } });
  expect(index.resolve({ ref: pin(patch).ref })).toMatchObject({ ok: true, entry: { pin: pin(patch) } });
  expect(Object.isFrozen(index) && found.ok && Object.isFrozen(found.entry.projection) && Object.isFrozen(found.entry.baseRef)).toBe(true);
  const mutable = structuredClone(entries);
  const snapshot = buildProfileVersionIndex(mutable);
  mutable[0]!.pin.digest = exact.digest;
  expect(snapshot.ok && snapshot.index.resolve(baseRef)).toMatchObject({ ok: true, entry: { pin: baseRef } });
});

it("refuses wrong namespace or digest, ambiguity, absent patches and malformed inputs", () => {
  const result = buildProfileVersionIndex([...entries, { pin: { ...exact, namespace: "other" }, profile: canonical }]);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const { index } = result;
  expect(index.resolve({ ...exact, namespace: "wrong" })).toEqual(refused("namespace-mismatch"));
  expect(index.resolve({ ...exact, digest: baseRef.digest })).toEqual(refused("digest-mismatch"));
  expect(index.resolve({ ref: exact.ref, digest: exact.digest })).toEqual(refused("ambiguous-ref"));
  expect(index.resolve({ ref: exact.ref, namespace: exact.namespace })).toEqual(refused("digest-mismatch"));
  for (const version of ["0.1.1", "0.2.0", "2.3.5", "2.0.0"]) expect(index.resolve({ ...exact, ref: `${legacy.id}@${version}` })).toEqual(refused("unknown-ref"));
  expect(index.resolve({ get ref() { throw new Error("bad"); } })).toEqual(refused("invalid-ref"));
  expect(buildProfileVersionIndex([entries[0]!, entries[0]!])).toEqual(refused("ambiguous-ref"));
  expect(buildProfileVersionIndex([{ ...entries[2]!, baseRef: { ...baseRef, digest: exact.digest } }, entries[0]!])).toEqual(refused("digest-mismatch"));
});

it("checks a metamodel pin against the exact authored tag", () => {
  const profile = { id: "model", version: "0.1.0", metamodel_version: "engram.metamodel/0.1.0", node_types: { item: {} } };
  const pin = { ref: "model@0.1.0", namespace: "example", digest: semanticProfileDigest(profile) };
  expect(buildProfileVersionIndex([{ pin, profile }]).ok).toBe(true);
  expect(buildProfileVersionIndex([{ pin, profile: { ...profile, metamodel_version: "engram.metamodel/v1" } }])).toEqual(refused("digest-mismatch"));
});
