import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BPMN_DESCRIPTOR_BYTES, BPMN_DESCRIPTOR_JSON, BPMN_DESCRIPTOR_SHA256 } from "../src/bpmn-profile/descriptor-inline.generated.js";
import { BPMN_RESOURCE_SHA256 } from "../src/bpmn-profile/pins-constants.js";
import { BPMN_BUNDLE_0_3_0 as inline } from "../src/bpmn-profile/bundle-inline.js";
import { BPMN_BUNDLE_0_3_0 as node } from "../src/bpmn-profile/bundle.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";

// S9b (H3): the browser entry of the sheet ontology may read no file, so the
// vendored bpmn-moddle descriptor it needs is inlined by
// `scripts/gen-sheet-browser-data.mjs`. This test is the proof that inlining
// loses nothing: the generated module decodes to the vendored file byte for
// byte, its digest is the pinned resource digest, and the generator is not
// stale. The module is exempt from the 150-line budget: it is generated data,
// not code.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VENDORED = join(ROOT, "src/bpmn-profile/vendor/bpmn-moddle-10.3.1/resources/bpmn/json/bpmn.json");
const GENERATED = join(ROOT, "src/bpmn-profile/descriptor-inline.generated.ts");

const vendoredText = readFileSync(VENDORED, "utf8");
const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

describe("inlined bpmn descriptor", () => {
  it("produces identical canonical BPMN 0.3.0 bundle bytes through both loaders", () => {
    expect(canonicalBytes(inline)).toBe(canonicalBytes(node));
    expect(sha256(canonicalBytes(inline.profile.declaration))).toBe(node.profile.artifactDigest);
  });
  it("restores the vendored file byte for byte", () => {
    expect(BPMN_DESCRIPTOR_JSON).toBe(vendoredText);
    expect(Buffer.byteLength(BPMN_DESCRIPTOR_JSON, "utf8")).toBe(BPMN_DESCRIPTOR_BYTES);
  });

  it("reports the pinned resource digest", () => {
    const pinned = BPMN_RESOURCE_SHA256["resources/bpmn/json/bpmn.json"];
    expect(BPMN_DESCRIPTOR_SHA256).toBe(pinned);
    expect(sha256(BPMN_DESCRIPTOR_JSON)).toBe(pinned);
    expect(sha256(vendoredText)).toBe(pinned);
  });

  it("keeps the payload free of comment-like text", () => {
    const onDisk = readFileSync(GENERATED, "utf8");
    // The marked encoding is the whole payload: no slash reaches the emitted literal. Comments in
    // the module's own source are fine — `tests/sheet-ontology-browser.test.ts` scans the built
    // bundle, where the bundler has already dropped them.
    expect(onDisk).toContain(JSON.stringify(vendoredText.split("/").join(String.fromCharCode(0))));
    // The load-time restore is what puts slashes back; that is the point of the U+0000 mark.
    expect(BPMN_DESCRIPTOR_JSON.includes("//")).toBe(true);
    expect(BPMN_DESCRIPTOR_JSON.includes(String.fromCharCode(0))).toBe(false);
  });

  it("is not stale", () => {
    const run = (): string =>
      execFileSync(process.execPath, [join(ROOT, "scripts/gen-sheet-browser-data.mjs"), "--check"], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    expect(run()).toContain("up to date");
  });
});
