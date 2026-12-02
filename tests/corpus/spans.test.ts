import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { digestFor, evidencePreimage } from "../../src/corpus/identity.js";
import {
  exactByteSpan,
  exactSpanFromUtf16,
  lineOnlyEvidence,
  mayPromoteLocator,
  SpanError,
  unanchoredEvidencePreimage,
  utf16RangeToUtf8,
} from "../../src/corpus/spans.js";

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
// Each public input is read exactly once here; every case below derives from these buffers.
const EXPECTED = JSON.parse(
  readFileSync(join(REPO, "tests/fixtures/corpus/l04/fixtures/graph/expected.json"), "utf8"),
) as {
  historicalSpan: { sliceBase64url: string; sliceSha256: string; beginUtf8: string; endUtf8: string; beginUtf16: string; endUtf16: string };
  unicode: { evidenceId: string; start: string; end: string; sliceBase64url: string; sliceSha256: string };
  identities: { evidence: { domain: string; input: unknown[]; canonicalPreimage: string; expectedDigest: string } };
  releases: {
    A: {
      rows: {
        renditions: { rendition_id: string; byte_length: string; bytes: string }[];
        evidence: {
          evidence_id: string;
          source_ref: string;
          source_sha256: string;
          text_sha256: string;
          role: string;
          start: null;
          end: null;
          slice_sha256: null;
          locator: unknown;
          citation: string;
        }[];
      };
    };
  };
};
const ANALYZE_PY = readFileSync(join(REPO, "worked/mixed-corpus/raw/analyze.py"));
const EXPECTED_PATH = JSON.parse(
  readFileSync(join(REPO, "tests/fixtures/corpus/expected-path.json"), "utf8"),
) as {
  sources: { source_ref: string; blob: string; raw_sha256: string }[];
  hops: {
    source_ref: string;
    slice: string;
    slice_sha256: string;
    occurrence: string;
    assertion_id: string;
    evidence_id: string;
    utf16: [string, string];
    utf8: [string, string];
  }[];
};
const ENTRY_TS = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/entry.ts"));
const ROUTE_TS = readFileSync(join(REPO, "tests/fixtures/corpus/tiny/src/route.ts"));

const sha256Hex = (data: Buffer): string => createHash("sha256").update(data).digest("hex");
const gitBlobId = (data: Buffer): string => {
  const head = Buffer.from(`blob ${data.length}\0`, "utf8");
  return createHash("sha1").update(Buffer.concat([head, data])).digest("hex");
};

describe("P06 byte evidence", () => {
  it("the callee of line 195 of the historical file converts from UTF-16 [7225,7244) to UTF-8 [7245,7264), and its 19 bytes hash to 099f029e61ab4b05a68ea4353464eba521628bff99e350d7f0701d72a686d83f", () => {
    expect(EXPECTED.historicalSpan.beginUtf16).toBe("7225");
    expect(EXPECTED.historicalSpan.endUtf16).toBe("7244");
    expect(EXPECTED.historicalSpan.beginUtf8).toBe("7245");
    expect(EXPECTED.historicalSpan.endUtf8).toBe("7264");
    const range = utf16RangeToUtf8(ANALYZE_PY, 7225, 7244);
    expect(range).toEqual({ startUtf8: 7245, endUtf8: 7264 });
    const span = exactSpanFromUtf16(ANALYZE_PY, 7225, 7244);
    expect(span.slice.toString("utf8")).toBe("_node_community_map");
    expect(span.slice).toHaveLength(19);
    expect(span.sliceSha256).toBe("sha256:099f029e61ab4b05a68ea4353464eba521628bff99e350d7f0701d72a686d83f");
    expect(EXPECTED.historicalSpan.sliceSha256).toBe("sha256:099f029e61ab4b05a68ea4353464eba521628bff99e350d7f0701d72a686d83f");
    const accepted = exactSpanFromUtf16(ANALYZE_PY, 7225, 7244, "sha256:099f029e61ab4b05a68ea4353464eba521628bff99e350d7f0701d72a686d83f");
    expect(accepted.slice.toString("utf8")).toBe("_node_community_map");
    expect(accepted.sliceSha256).toBe("sha256:099f029e61ab4b05a68ea4353464eba521628bff99e350d7f0701d72a686d83f");
    expect(Buffer.from(EXPECTED.historicalSpan.sliceBase64url, "base64url").toString("utf8")).toBe("_node_community_map");
    const lineOf = ANALYZE_PY.subarray(0, span.startUtf8).toString("utf8").split("\n").length;
    expect(lineOf).toBe(195);
  });

  it("the L04 evidence identity is reproduced with its offsets as the decimal strings \"88\" and \"95\", and its slice equals /unicode of expected.json", () => {
    expect(EXPECTED.unicode.start).toBe("88");
    expect(EXPECTED.unicode.end).toBe("95");
    const rendition = EXPECTED.releases.A.rows.renditions.find(
      (r) => r.rendition_id === "sha256:8edc2fab692faf921784c32cebd234fc15594749d240cbd3ade89dae17c08d42",
    );
    expect(rendition?.byte_length).toBe("99");
    const bytes = Buffer.from(rendition?.bytes ?? "", "base64url");
    expect(bytes).toHaveLength(99);
    const range = utf16RangeToUtf8(bytes, 83, 87);
    expect(range).toEqual({ startUtf8: 88, endUtf8: 95 });
    const span = exactByteSpan(bytes, 88, 95);
    expect(span.slice.toString("utf8")).toBe("🔑é");
    expect(span.slice.toString("base64url")).toBe(EXPECTED.unicode.sliceBase64url);
    expect(span.sliceSha256).toBe("sha256:71aa3faddd4a5dd1471b706b2d255c680f92aba4c7c3104e8baf3a7298f7aa45");
    expect(EXPECTED.unicode.sliceSha256).toBe("sha256:71aa3faddd4a5dd1471b706b2d255c680f92aba4c7c3104e8baf3a7298f7aa45");
    const vector = EXPECTED.identities.evidence;
    expect(vector.input).toEqual([
      "repo/demo/src/dispatch.ts",
      "sha256:00a2acc03c1da36422ad562aee67489aa36f0661652cdc4dcdd67d31be8b68e4",
      "sha256:00a2acc03c1da36422ad562aee67489aa36f0661652cdc4dcdd67d31be8b68e4",
      null,
      "88",
      "95",
      "quote",
    ]);
    const [sr, ss, ts, conv, st, en, role] = vector.input as [string, string, string, unknown, string, string, string];
    expect(typeof st).toBe("string");
    expect(typeof en).toBe("string");
    expect(canonicalBytes(evidencePreimage(sr, ss, ts, conv, st, en, role))).toBe(vector.canonicalPreimage);
    expect(digestFor(vector.domain, evidencePreimage(sr, ss, ts, conv, st, en, role))).toBe(vector.expectedDigest);
    expect(vector.expectedDigest).toBe("sha256:37eecde6eb6620a6c55df5256061f85d9be49873ca3252221be8e97d968a2b95");
    expect(EXPECTED.unicode.evidenceId).toBe("sha256:37eecde6eb6620a6c55df5256061f85d9be49873ca3252221be8e97d968a2b95");
  });

  it("a byte-order mark, an astral character, a decomposed character and CRLF endings are kept and counted exactly", () => {
    const rendition = EXPECTED.releases.A.rows.renditions.find(
      (r) => r.rendition_id === "sha256:8edc2fab692faf921784c32cebd234fc15594749d240cbd3ade89dae17c08d42",
    );
    const bytes = Buffer.from(rendition?.bytes ?? "", "base64url");
    expect(bytes.subarray(0, 3).toString("hex")).toBe("efbbbf");
    expect(bytes.includes(Buffer.from([0xf0, 0x9f, 0x94, 0xad]))).toBe(true);
    expect(bytes.includes(Buffer.from([0xf0, 0x9f, 0x94, 0x91]))).toBe(true);
    expect(bytes.includes(Buffer.from([0x65, 0xcc, 0x81]))).toBe(true);
    expect(bytes.includes(Buffer.from("é", "utf8"))).toBe(false);
    let crlf = 0;
    for (let i = 0; i < bytes.length - 1; i++) if (bytes[i] === 13 && bytes[i + 1] === 10) crlf += 1;
    expect(crlf).toBe(3);
    let loneLf = 0;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] === 10 && bytes[i - 1] !== 13) loneLf += 1;
    expect(loneLf).toBe(0);
    const span = exactSpanFromUtf16(bytes, 1, 11);
    expect(span.startUtf8).toBe(3);
    expect(span.endUtf8).toBe(16);
    expect(span.slice.toString("utf8")).toBe("// 🔭 é\r\n");
    expect(span.slice).toHaveLength(13);
    expect(span.sliceSha256).toBe("sha256:23bf72a0fb5db30c96d91dd458116f79bf78f2647d987805b169a99ab93a2282");
  });

  it("a UTF-16 index inside a surrogate pair, and a byte range that cuts a multibyte character, are refused", () => {
    const rendition = EXPECTED.releases.A.rows.renditions.find(
      (r) => r.rendition_id === "sha256:8edc2fab692faf921784c32cebd234fc15594749d240cbd3ade89dae17c08d42",
    );
    const bytes = Buffer.from(rendition?.bytes ?? "", "base64url");
    expect(() => utf16RangeToUtf8(bytes, 84, 87)).toThrow(expect.objectContaining({ code: "corpus-span-surrogate-boundary" }));
    expect(() => utf16RangeToUtf8(bytes, 83, 84)).toThrow(expect.objectContaining({ code: "corpus-span-surrogate-boundary" }));
    expect(() => exactByteSpan(bytes, 88, 90)).toThrow(expect.objectContaining({ code: "corpus-span-utf8-boundary" }));
    expect(() => exactByteSpan(bytes, 89, 95)).toThrow(expect.objectContaining({ code: "corpus-span-utf8-boundary" }));
    expect(() => exactByteSpan(bytes, 95, 95)).toThrow(expect.objectContaining({ code: "corpus-span-empty" }));
    expect(() => exactByteSpan(bytes, 200, 201)).toThrow(expect.objectContaining({ code: "corpus-span-range" }));
    expect(() => exactSpanFromUtf16(bytes, 83, 87, "sha256:0000000000000000000000000000000000000000000000000000000000000000")).toThrow(
      expect.objectContaining({ code: "corpus-span-digest-mismatch" }),
    );
    expect(() => utf16RangeToUtf8(Buffer.from([0xff, 0xfe]), 0, 1)).toThrow(expect.objectContaining({ code: "corpus-span-not-utf8" }));
    expect(() => utf16RangeToUtf8(bytes, 0, 999)).toThrow(expect.objectContaining({ code: "corpus-span-range" }));
    expect(() => utf16RangeToUtf8(bytes, 6, 3)).toThrow(expect.objectContaining({ code: "corpus-span-range" }));
    expect(() => utf16RangeToUtf8(bytes, 1.5, 3)).toThrow(expect.objectContaining({ code: "corpus-span-range" }));
    expect(() => exactByteSpan(bytes, 95, 88)).toThrow(expect.objectContaining({ code: "corpus-span-range" }));
    expect(() => exactByteSpan(Buffer.concat([Buffer.from([0xff]), Buffer.from("ab", "utf8")]), 1, 3)).toThrow(
      expect.objectContaining({ code: "corpus-span-not-utf8" }),
    );
    expect(() => exactByteSpan(bytes, 95, 95)).toThrow(SpanError);
  });

  it("with duplicate names only a unique syntax node or a rendition-specific exact anchor promotes a locator to an exact span; a line, a page box or a first text match does not", () => {
    expect(mayPromoteLocator({ kind: "syntax-node", unique: true, renditionSpecific: false })).toBe(true);
    expect(mayPromoteLocator({ kind: "syntax-node", unique: false, renditionSpecific: false })).toBe(false);
    expect(mayPromoteLocator({ kind: "exact-anchor", unique: false, renditionSpecific: true })).toBe(true);
    expect(mayPromoteLocator({ kind: "exact-anchor", unique: false, renditionSpecific: false })).toBe(false);
    expect(mayPromoteLocator({ kind: "line", unique: true, renditionSpecific: true })).toBe(false);
    expect(mayPromoteLocator({ kind: "page-box", unique: true, renditionSpecific: true })).toBe(false);
    expect(mayPromoteLocator({ kind: "first-match", unique: false, renditionSpecific: false })).toBe(false);
  });

  it("line-only evidence has null start, end and slice digest and uses the unanchored preimage", () => {
    const frozen = EXPECTED.releases.A.rows.evidence.find(
      (e) => e.evidence_id === "sha256:a5138b327be248ab46344fdc6265f39efa1a64fbd2464fa8b7209e44ce879d03",
    );
    expect(frozen?.source_ref).toBe("repo/demo/src/bindings.ts");
    expect(frozen?.source_sha256).toBe("sha256:4c4bc828161f5326334e49e1875147d0736f100ad6d79b3a8c6378ef23c4946e");
    expect(frozen?.text_sha256).toBe("sha256:4c4bc828161f5326334e49e1875147d0736f100ad6d79b3a8c6378ef23c4946e");
    expect(frozen?.role).toBe("mention");
    expect(frozen?.citation).toBe("dispatch");
    expect(frozen?.locator).toEqual({ line: 1 });
    const row = lineOnlyEvidence(
      "repo/demo/src/bindings.ts",
      "sha256:4c4bc828161f5326334e49e1875147d0736f100ad6d79b3a8c6378ef23c4946e",
      "sha256:4c4bc828161f5326334e49e1875147d0736f100ad6d79b3a8c6378ef23c4946e",
      null,
      { line: 1 },
      "mention",
      "dispatch",
    );
    expect(row.start).toBeNull();
    expect(row.end).toBeNull();
    expect(row.sliceSha256).toBeNull();
    expect(row.preimage).toEqual([
      "unanchored",
      "repo/demo/src/bindings.ts",
      "sha256:4c4bc828161f5326334e49e1875147d0736f100ad6d79b3a8c6378ef23c4946e",
      "sha256:4c4bc828161f5326334e49e1875147d0736f100ad6d79b3a8c6378ef23c4946e",
      null,
      { line: 1 },
      "mention",
      "dispatch",
    ]);
    expect(digestFor("engram-corpus/evidence/v1", row.preimage)).toBe(
      "sha256:a5138b327be248ab46344fdc6265f39efa1a64fbd2464fa8b7209e44ce879d03",
    );
    expect(frozen?.evidence_id).toBe("sha256:a5138b327be248ab46344fdc6265f39efa1a64fbd2464fa8b7209e44ce879d03");
    expect(digestFor("engram-corpus/evidence/v1", row.preimage)).toBe(frozen?.evidence_id);
    expect(unanchoredEvidencePreimage("s", "a", "t", null, { line: 1 }, "role", "cit")).toEqual([
      "unanchored",
      "s",
      "a",
      "t",
      null,
      { line: 1 },
      "role",
      "cit",
    ]);
  });

  it("both callee ranges of expected-path.json convert and hash as frozen", () => {
    expect(EXPECTED_PATH.hops).toHaveLength(2);
    const first = EXPECTED_PATH.hops[0];
    const second = EXPECTED_PATH.hops[1];
    expect(gitBlobId(ENTRY_TS)).toBe("4dbd27d8f56a735bf2ca21c00d601d8cfc79a493");
    expect(gitBlobId(ROUTE_TS)).toBe("5710be6c999d8365f23c8462f6cfab1dcdc8bb5b");
    expect(sha256Hex(ENTRY_TS)).toBe("dc867758d226ad4299ba7b9d2e95b66e3587fbeb0851a02977df3dc3e7bdb01e");
    expect(sha256Hex(ROUTE_TS)).toBe("a7e75febabc5a511f85986cbfde2714d07fe98e1db4f390670d26022bf615d7d");
    expect(first?.utf8).toEqual(["80", "88"]);
    expect(first?.utf16).toEqual(["80", "88"]);
    const one = exactSpanFromUtf16(ENTRY_TS, 80, 88);
    expect(one.startUtf8).toBe(80);
    expect(one.endUtf8).toBe(88);
    expect(one.slice.toString("utf8")).toBe("dispatch");
    expect(one.sliceSha256).toBe("sha256:db8d1b6d64e4ec90ceb335fc4344e75799fdc20cd236d27cc85ed4783a33d3fa");
    expect(first?.slice).toBe("dispatch");
    expect(first?.slice_sha256).toBe("db8d1b6d64e4ec90ceb335fc4344e75799fdc20cd236d27cc85ed4783a33d3fa");
    expect(first?.occurrence).toBe("calls@80-88");
    expect(first?.assertion_id).toBe("sha256:0670870ee3bc914f7510690049d832e18070ca70694ff124dcf0680a4086f19f");
    expect(first?.evidence_id).toBe("sha256:bf333ea81db70c9310023b9b0f765c80643e8c7adfd86301fbf7b49e882946ca");
    expect(second?.utf8).toEqual(["177", "181"]);
    expect(second?.utf16).toEqual(["177", "181"]);
    const two = exactSpanFromUtf16(ROUTE_TS, 177, 181);
    expect(two.startUtf8).toBe(177);
    expect(two.endUtf8).toBe(181);
    expect(two.slice.toString("utf8")).toBe("blue");
    expect(two.sliceSha256).toBe("sha256:16477688c0e00699c6cfa4497a3612d7e83c532062b64b250fed8908128ed548");
    expect(second?.slice).toBe("blue");
    expect(second?.slice_sha256).toBe("16477688c0e00699c6cfa4497a3612d7e83c532062b64b250fed8908128ed548");
    expect(second?.occurrence).toBe("calls@177-181");
    expect(second?.assertion_id).toBe("sha256:ef7321df7dc987e219d87139a29605ebb08d59f765cbf83f0c3dee80b5326f77");
    expect(second?.evidence_id).toBe("sha256:35bafd4fc0baed93e31fd877f84f176dcc28ad12577c66696fd382279fcda6ef");
  });
});
