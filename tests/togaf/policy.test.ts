import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { normalizeOntologyProfile, parseOntologyProfile } from "../../src/ontology-profile.js";
import { LinkedRefusal } from "../../src/retrieval/linked/refusal.js";
import { togafBundleDigest } from "../../src/togaf/policy.js";
import { createTogafValidator } from "../../src/togaf/rows.js";

const read = (file: string) => readFileSync("profiles/togaf/0.1.0/" + file, "utf8");
const profile = normalizeOntologyProfile(parseOntologyProfile(read("profile.yaml")));
const semantics = JSON.parse(read("semantics.json"));

it("refuses malformed or obsolete policy before inspecting private rows", () => {
  for (const policy of [undefined, null, [], false, { allowCrossLevelGuidance: true },
    { guidancePolicy: "strict" }, { guidancePolicy: false }, { guidancePolicy: null }]) {
    try {
      createTogafValidator({ profile, semantics: { ...semantics, policy } });
    } catch (e) {
      expect(e).toBeInstanceOf(LinkedRefusal);
      expect(e).toMatchObject({ code: "invalid_input", diagnostics: [
        { severity: "error", code: "togaf-pack-invalid", path: "pack", subjectRef: "pack[0]" },
      ] });
      continue;
    }
    expect.fail("accepted invalid policy " + JSON.stringify(policy));
  }
});

it("binds the effective policy once for the snapshot", () => {
  const policy = { guidancePolicy: "prefer-same-level" };
  const validate = createTogafValidator({ profile, semantics: { ...semantics, policy } });
  policy.guidancePolicy = "same-level-only";
  const data = JSON.parse(readFileSync("tests/fixtures/togaf/blocks.json", "utf8"));
  data.nodes[6].level = "foundation";
  expect(validate(data)).toMatchObject({ refusal: undefined, report: { ok: true, diagnostics: [
    { severity: "warning", code: "togaf-guidance-cross-level", path: "edges", subjectRef: "edges[7]" },
  ] } });
});

it("pins both the raw semantics and the effective policy in the §5 release digest", () => {
  const native = "2e437a5b2e4f566859d0789e78fcd3ede9192315b95804cd70dbe91127f38c5f";
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const bytes = read("semantics.json");
  // Hold all member hashes fixed to isolate the final policy slot. Other member hashes are synthetic.
  const members = (h2: string) => ["1".repeat(64), h2, "3".repeat(64), "4".repeat(64), "5".repeat(64)] as const;
  const hashes = members(sha(bytes));
  const preferred = "093f4545aef15366f0e5b46082ae6b83376fbbe73f66fceeda788357c33b6fe5";
  expect(togafBundleDigest(native, hashes, semantics.policy)).toBe(preferred);
  expect(togafBundleDigest(native, hashes, {})).toBe(preferred);
  expect(togafBundleDigest(native, hashes, { guidancePolicy: "same-level-only" }))
    .toBe("9fa3dae9528e6ba50e2e348972c7f517f073a35c18550f9fcf23b5114e0ff776");
  const strict = bytes.replace("prefer-same-level", "same-level-only");
  expect(togafBundleDigest(native, members(sha(strict)), JSON.parse(strict).policy))
    .toBe("88649143895264d7d9692250add09e70b4d0971dfa29563545c40f30f55bfeda");
});
