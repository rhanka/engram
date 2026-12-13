import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildFragranceContext,
  contextDigest,
  parseFragranceContext,
  resolveFragranceTermIri,
  verifyFragranceContext,
} from "../src/fragrance/context.js";
import type { FragranceContextDocument } from "../src/fragrance/context.js";
import { FRAGRANCE_TERM_PREFIX } from "../src/fragrance/namespaces.js";
import { resolveFragranceRelease } from "../src/fragrance/release.js";

const PUBLISHED = "fragrance@0.1.0";

function publishedRelease() {
  const resolved = resolveFragranceRelease(PUBLISHED);
  if (!resolved.ok) throw new Error(`release refused: ${resolved.detail}`);
  return resolved.release;
}

function builtContext(terms: readonly string[]): FragranceContextDocument {
  const built = buildFragranceContext(terms);
  if (!built.ok) throw new Error(`${built.code}: ${built.detail}`);
  return built.document;
}

function editable(document: FragranceContextDocument): Record<string, string | number> {
  return { ...document["@context"] };
}

describe("fragrance JSON-LD context mapping", () => {
  it("maps every declared type injectively onto the term namespace", () => {
    const release = publishedRelease();
    const terms = Object.keys(release.profile.node_types);
    const published = parseFragranceContext(readFileSync(release.contextPath, "utf-8"));

    expect(published.ok).toBe(true);
    if (!published.ok) return;
    expect(published.document).toEqual(builtContext(terms));
    expect(published.document["@context"]["@version"]).toBe(1.1);
    const iris = terms.map((term) => published.document["@context"][term]);
    expect(iris).toEqual(terms.map((term) => `${FRAGRANCE_TERM_PREFIX}${term}`));
    expect(new Set(iris).size).toBe(terms.length);
    expect(contextDigest(readFileSync(release.contextPath, "utf-8"))).toBe(release.contextDigest);
  });

  it("verifies the published context against the manifest digest", () => {
    const release = publishedRelease();
    const raw = readFileSync(release.contextPath, "utf-8");
    const verified = verifyFragranceContext(release.profile, raw, release.contextDigest);

    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.digest).toBe(release.contextDigest);
    expect(verified.termIris.Fragrance).toBe(`${FRAGRANCE_TERM_PREFIX}Fragrance`);
    expect(Object.keys(verified.termIris)).toHaveLength(
      Object.keys(release.profile.node_types).length,
    );
  });

  it("resolves a declared type and refuses an unknown one", () => {
    const release = publishedRelease();

    expect(resolveFragranceTermIri(release.profile, "Substance")).toEqual({
      ok: true,
      iri: `${FRAGRANCE_TERM_PREFIX}Substance`,
    });
    expect(resolveFragranceTermIri(release.profile, "Nose"))
      .toMatchObject({ ok: false, code: "unknown_type" });
    expect(resolveFragranceTermIri(release.profile, "fragrance"))
      .toMatchObject({ ok: false, code: "unknown_type" });
    expect(resolveFragranceTermIri(release.profile, "Fragrance-Molecule"))
      .toMatchObject({ ok: false, code: "invalid_term_id" });
    expect(resolveFragranceTermIri(release.profile, `T${"0".repeat(64)}`))
      .toMatchObject({ ok: false, code: "invalid_term_id" });
  });

  it("refuses a context that omits a declared type", () => {
    const release = publishedRelease();
    const terms = Object.keys(release.profile.node_types).filter((term) => term !== "Fragrance");

    const verified = verifyFragranceContext(release.profile, builtContext(terms));

    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("missing_term");
    expect(verified.detail).toContain("Fragrance");
  });

  it("refuses an extra term the profile does not declare", () => {
    const release = publishedRelease();
    const terms = [...Object.keys(release.profile.node_types), "Nose"];

    const verified = verifyFragranceContext(release.profile, builtContext(terms));

    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("unknown_term");
    expect(verified.detail).toContain("Nose");
  });

  it("refuses a remote context", () => {
    const release = publishedRelease();

    for (const raw of [
      '{"@context":"https://example.org/fragrance.jsonld"}',
      '{"@context":{"Substance":"https://example.org/term/Substance"}}',
      JSON.stringify({ "@context": { "@version": 1.1, "@import": "https://example.org/c.jsonld" } }),
    ]) {
      const verified = verifyFragranceContext(release.profile, raw);
      expect(verified.ok).toBe(false);
      if (verified.ok) continue;
      expect(verified.code).toBe("remote_context_forbidden");
    }
  });

  it("refuses a mapping whose IRI is not the declared term IRI", () => {
    const release = publishedRelease();
    const document = editable(builtContext(Object.keys(release.profile.node_types)));
    document.Substance = `${FRAGRANCE_TERM_PREFIX}Material`;

    const verified = verifyFragranceContext(release.profile, { "@context": document });

    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("mapping_mismatch");
    expect(verified.detail).toContain("Substance");
  });

  it("refuses bytes that do not match the expected digest", () => {
    const release = publishedRelease();
    const raw = readFileSync(release.contextPath, "utf-8");

    const verified = verifyFragranceContext(release.profile, raw, "0".repeat(64));

    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.code).toBe("digest_mismatch");
  });

  it("digests the exact published UTF-8 bytes", () => {
    const release = publishedRelease();
    const raw = readFileSync(release.contextPath, "utf-8");

    expect(contextDigest(raw)).toBe(release.contextDigest);
    expect(contextDigest(Buffer.from(raw, "utf-8"))).toBe(release.contextDigest);
    expect(contextDigest(`${raw}\n`)).not.toBe(release.contextDigest);
  });

  it("refuses duplicate and invalid term ids when building a context", () => {
    const terms = Object.keys(publishedRelease().profile.node_types);

    expect(buildFragranceContext([...terms, "Substance"]))
      .toMatchObject({ ok: false, code: "duplicate_term" });
    expect(buildFragranceContext([...terms, "Molecule-1"]))
      .toMatchObject({ ok: false, code: "invalid_term_id" });
    expect(buildFragranceContext(terms)).toMatchObject({ ok: true });
  });
});
