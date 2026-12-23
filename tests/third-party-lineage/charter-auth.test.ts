import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type {
  H2AMandateTrustRootPort,
  H2AWireMandateEnvelope,
  LineageRegistryClock,
} from "../../src/lineage-registry/ports.js";
import { METAMODEL_DIAGNOSTIC_CODES } from "../../src/metamodel/diagnostics.js";
import { VALID_LINEAGES } from "../../src/metamodel/validate-common.js";
import {
  THIRD_PARTY_ALLOWED_LICENCES,
  THIRD_PARTY_CHARTER_SCHEMA,
  THIRD_PARTY_MAX_TEMPLATE_BYTES,
  type ThirdPartyLineageId,
  type ThirdPartyProvenance,
  type ThirdPartyPublisherCharter,
} from "../../src/lineage-registry/third-party/contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_CODES } from "../../src/lineage-registry/third-party/diagnostics.js";
import {
  createStaticPublisherCharterStore,
  resolvePublisherCharter,
  validatePublisherCharter,
  type PublisherCharterStorePort,
} from "../../src/lineage-registry/third-party/charter.js";
import {
  THIRD_PARTY_SOURCE_REVISION_RE,
  isPinnedSourceRevision,
  thirdPartyRegistrationRight,
  verifyThirdPartyMandate,
  type ThirdPartyAuthContext,
  type ThirdPartyAuthRequest,
} from "../../src/lineage-registry/third-party/auth.js";

const charterUrl = new URL("../../src/lineage-registry/third-party/charter.ts", import.meta.url);
const authUrl = new URL("../../src/lineage-registry/third-party/auth.ts", import.meta.url);

const LINEAGE = "ext.sentropic-ds.ui" as ThirdPartyLineageId;
const OTHER_LINEAGE = "ext.sentropic-ds.widgets" as ThirdPartyLineageId;
const REPO = "github.com/sentropic/design-system";
const COMMIT = "fbabb4ff97211a50a26673c9fbc9e7c9c55b8333";
const NOW = "2024-03-01T12:00:00.000Z";
const TOMORROW = "2024-03-02T12:00:00.000Z";
const RAW_SHA256 = `sha256:${"a".repeat(64)}` as const;

function countedLines(text: string): number {
  let inBlock = false;
  let count = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (line === "" || line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      if (!line.includes("*/")) inBlock = true;
      continue;
    }
    count += 1;
  }
  return count;
}

/** Independent RFC 8785 serialisation of the JSON this suite builds (strings, integers, booleans, null). */
function jcs(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  const members = Object.entries(value).filter(([, member]) => member !== undefined);
  members.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${members.map(([name, member]) => `${JSON.stringify(name)}:${jcs(member)}`).join(",")}}`;
}

const sha256 = (bytes: string): string => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

interface Signer {
  readonly keyId: string;
  readonly instance: string;
  readonly publicKeyPem: string;
  readonly privateKeyPem: string;
}

function signer(keyId: string, instance: string): Signer {
  const pair = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { keyId, instance, publicKeyPem: pair.publicKey, privateKeyPem: pair.privateKey };
}

/** Keys generated for this suite. No key of any real system is read. */
const PARTNER = signer("key:partner", "sentropic-ds-ci");
const STRANGER = signer("key:stranger", "sentropic-ds-ci");
const ELSEWHERE = signer("key:elsewhere", "other-ci");
const REVOKED_KEY = signer("key:revoked", "sentropic-ds-ci");

type Loose = Record<string, unknown>;

interface MandateParts {
  readonly by?: Signer;
  readonly actorInstance?: string;
  readonly rights?: readonly string[];
  readonly expiresAt?: string;
  readonly baseArtifactHash?: string;
  readonly omitExpiry?: boolean;
}

function signedMandate(parts: MandateParts = {}) {
  const by = parts.by ?? PARTNER;
  const unsigned: Loose = {
    protocol: "sentropic.h2a",
    version: "0.1",
    id: "env:mandate:tp2",
    type: "event",
    artifactKind: "MANDATE",
    createdAt: NOW,
    actor: { instance: parts.actorInstance ?? by.instance, role: "PRINCIPAL", scope: "scope:workspace" },
    body: {
      kind: "MANDATE",
      id: "mandate:tp2",
      instance: by.instance,
      role: "AGENTS",
      scope: "scope:workspace",
      rights: [...(parts.rights ?? [thirdPartyRegistrationRight(LINEAGE)])],
      ...(parts.omitExpiry === true ? {} : { expiresAt: parts.expiresAt ?? TOMORROW }),
    },
    ...(parts.baseArtifactHash === undefined ? {} : { baseArtifactHash: parts.baseArtifactHash }),
  };
  const value = sign(null, Buffer.from(jcs(unsigned), "utf8"), by.privateKeyPem).toString("base64");
  return {
    wireEnvelope: { ...unsigned, signatures: [{ by: by.keyId, alg: "ed25519", value }] } as unknown as H2AWireMandateEnvelope,
    envelopeDigest: sha256(jcs(unsigned)),
  };
}

function charter(patch: Partial<ThirdPartyPublisherCharter> = {}): ThirdPartyPublisherCharter {
  return {
    schema: THIRD_PARTY_CHARTER_SCHEMA,
    publisherId: "sentropic-ds",
    callerProvider: "partner.sentropic-ds",
    actorInstance: "sentropic-ds-ci",
    allowedLineages: [LINEAGE],
    allowedSourceRepos: [REPO],
    trustedKeyIds: [PARTNER.keyId],
    licenceAllowlist: ["MIT"],
    defaultVisibility: "public",
    maxTemplateBytes: 2 ** 20,
    status: "active",
    charteredAtIso: "2026-12-22T00:00:00.000Z",
    governanceRef: "gov:tp2",
    ...patch,
  };
}

function provenance(patch: Partial<ThirdPartyProvenance> = {}): ThirdPartyProvenance {
  return {
    sourceRepo: REPO,
    sourcePath: "packages/ui-ontology/profiles/ui/v1/profile.yaml",
    sourceRevision: COMMIT,
    validatorPin: { packageName: "@sentropic/engram", version: "0.35.0", commitSha: "b".repeat(40) },
    licenceClosure: { licences: ["MIT"], closureDigest: "c".repeat(64) },
    coverage: { declaredLimits: "bindings-only", coverageDigest: "d".repeat(64) },
    ...patch,
  };
}

const trustRoot: H2AMandateTrustRootPort = {
  resolvePublicKey: (keyId: string) => {
    if (keyId === PARTNER.keyId) return { publicKeyPem: PARTNER.publicKeyPem };
    if (keyId === STRANGER.keyId) return { publicKeyPem: STRANGER.publicKeyPem };
    if (keyId === ELSEWHERE.keyId) return { publicKeyPem: ELSEWHERE.publicKeyPem, instance: "other-ci" };
    if (keyId === REVOKED_KEY.keyId) return { publicKeyPem: REVOKED_KEY.publicKeyPem, revoked: true };
    return null;
  },
};

const clockAt = (iso: string): LineageRegistryClock => ({ now: () => iso });

function context(store?: PublisherCharterStorePort, at = NOW): ThirdPartyAuthContext {
  return {
    charterStore: store ?? createStaticPublisherCharterStore([charter()]),
    trustRoot,
    clock: clockAt(at),
  };
}

function request(patch: Partial<ThirdPartyAuthRequest> = {}): ThirdPartyAuthRequest {
  const mandate = signedMandate();
  return {
    lineage: LINEAGE,
    callerProvider: "partner.sentropic-ds",
    wireEnvelope: mandate.wireEnvelope,
    envelopeDigest: mandate.envelopeDigest as ThirdPartyAuthRequest["envelopeDigest"],
    provenance: provenance(),
    ...patch,
  };
}

function codeAndPath(result: ReturnType<typeof verifyThirdPartyMandate>): string {
  return result.ok ? "ok" : `${result.diagnostic.code}@${result.diagnostic.path}`;
}

describe("third-party lineage TP-2 charter store and validation", () => {
  it("accepts a well-formed active charter and returns a frozen defensive copy", () => {
    const source = charter({ allowedLineages: [LINEAGE, OTHER_LINEAGE], licenceAllowlist: ["MIT", "CC0"] });
    const result = validatePublisherCharter(source);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.charter).toEqual(source);
      expect(Object.isFrozen(result.charter)).toBe(true);
      expect(Object.isFrozen(result.charter.allowedLineages)).toBe(true);
      expect(Object.isFrozen(result.charter.trustedKeyIds)).toBe(true);
    }
    source.allowedLineages = [];
    source.trustedKeyIds.push(STRANGER.keyId);
    if (result.ok) {
      expect(result.charter.allowedLineages).toEqual([LINEAGE, OTHER_LINEAGE]);
      expect(result.charter.trustedKeyIds).toEqual([PARTNER.keyId]);
    }
    expect(validatePublisherCharter(charter({ defaultVisibility: "private:tenant-a" })).ok).toBe(true);
    expect(validatePublisherCharter(charter({ status: "suspended", trustedKeyIds: [] })).ok).toBe(true);
    expect(
      validatePublisherCharter(charter({ status: "revoked", trustedKeyIds: [], revocationReason: "key compromise" })).ok,
    ).toBe(true);
  });

  it("resolves charters by lineage through the static store and refuses absent lineages", () => {
    const store = createStaticPublisherCharterStore([charter()]);
    const found = resolvePublisherCharter(store, LINEAGE);
    expect(found.ok).toBe(true);
    if (found.ok) expect(found.charter.publisherId).toBe("sentropic-ds");
    const missing = resolvePublisherCharter(store, "ext.acme.ui" as ThirdPartyLineageId);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.diagnostic).toMatchObject({
        code: "MM_TP_PUBLISHER_NOT_CHARTERED",
        severity: "error",
        path: "lineage",
        lineage: "ext.acme.ui",
      });
      expect(Object.isFrozen(missing.diagnostic)).toBe(true);
    }
    const empty = resolvePublisherCharter(createStaticPublisherCharterStore([]), LINEAGE);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.diagnostic.code).toBe("MM_TP_PUBLISHER_NOT_CHARTERED");
  });

  it("refuses a lineage claimed by more than one charter record, in either order", () => {
    const revoked = charter({ status: "revoked", revocationReason: "key compromise" });
    for (const records of [[charter(), revoked], [revoked, charter()]]) {
      const store = createStaticPublisherCharterStore(records);
      expect(store.resolveCharter(LINEAGE)).toBeNull();
      const resolved = resolvePublisherCharter(store, LINEAGE);
      expect(resolved.ok).toBe(false);
      if (!resolved.ok) {
        expect(resolved.diagnostic).toMatchObject({
          code: "MM_TP_PUBLISHER_SCOPE_VIOLATION",
          path: "auth.charter",
          lineage: LINEAGE,
        });
      }
      expect(codeAndPath(verifyThirdPartyMandate(request(), context(store)))).toBe(
        "MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.charter",
      );
    }
  });

  it("refuses malformed charters: schema, publisher mismatch, licences, bounds, repos, keys, instants", () => {
    const refused = (raw: unknown): string => {
      const result = validatePublisherCharter(raw);
      return result.ok ? "ok" : `${result.diagnostic.code}@${result.diagnostic.path}`;
    };
    const scope = "MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.charter";
    expect(refused(null)).toBe("MM_TP_PUBLISHER_NOT_CHARTERED@auth.charter");
    expect(refused("charter")).toBe("MM_TP_PUBLISHER_NOT_CHARTERED@auth.charter");
    expect(refused([charter()])).toBe("MM_TP_PUBLISHER_NOT_CHARTERED@auth.charter");
    expect(refused(charter({ schema: "engram.third-party-publisher-charter/v9" as never }))).toBe(scope);
    expect(refused({ ...charter(), surprise: true })).toBe(scope);
    expect(refused(charter({ publisherId: "acme" }))).toBe(scope);
    expect(refused(charter({ publisherId: "core" }))).toBe(scope);
    expect(refused(charter({ allowedLineages: [] }))).toBe(scope);
    expect(refused(charter({ allowedLineages: [LINEAGE, LINEAGE] }))).toBe(scope);
    expect(refused(charter({ allowedLineages: ["ext.acme.ui" as ThirdPartyLineageId] }))).toBe(scope);
    expect(refused(charter({ allowedLineages: ["archi" as never] }))).toBe(scope);
    expect(refused(charter({ trustedKeyIds: [] }))).toBe(scope);
    expect(refused(charter({ trustedKeyIds: [""] }))).toBe(scope);
    expect(refused(charter({ licenceAllowlist: [] }))).toBe(scope);
    expect(refused(charter({ licenceAllowlist: ["GPL-3.0"] as never }))).toBe(scope);
    expect(refused(charter({ licenceAllowlist: ["MIT", "MIT"] }))).toBe(scope);
    expect(refused(charter({ maxTemplateBytes: 0 }))).toBe(scope);
    expect(refused(charter({ maxTemplateBytes: THIRD_PARTY_MAX_TEMPLATE_BYTES + 1 }))).toBe(scope);
    expect(refused(charter({ maxTemplateBytes: 1.5 }))).toBe(scope);
    expect(refused(charter({ charteredAtIso: "2026-12-22" }))).toBe(scope);
    expect(refused(charter({ charteredAtIso: "2026-13-22T00:00:00.000Z" }))).toBe(scope);
    expect(refused(charter({ charteredAtIso: "2026-02-30T00:00:00.000Z" }))).toBe(scope);
    expect(refused(charter({ charteredAtIso: "2026-12-22T25:00:00.000Z" }))).toBe(scope);
    expect(refused(charter({ status: "revoked" }))).toBe(scope);
    expect(refused(charter({ revocationReason: "stale" }))).toBe(scope);
    expect(refused(charter({ status: "paused" as never }))).toBe(scope);
    expect(refused(charter({ defaultVisibility: "private:" }))).toBe(scope);
    expect(refused(charter({ defaultVisibility: "PRIVATE:tenant-a" as never }))).toBe(scope);
    expect(refused(charter({ callerProvider: "" }))).toBe(scope);
    expect(refused(charter({ allowedSourceRepos: [] }))).toBe(scope);
    for (const repo of [
      "https://github.com/org/repo",
      "github.com/org/repo.git",
      "user:pass@github.com/org/repo",
      "github.com/org",
      "GitHub.com/org/repo",
      "github.com/org/repo ",
      "github.com//repo",
      "localhost/org/repo",
    ]) {
      expect(refused(charter({ allowedSourceRepos: [repo] })), repo).toBe(scope);
    }
    expect(validatePublisherCharter(charter({ maxTemplateBytes: THIRD_PARTY_MAX_TEMPLATE_BYTES })).ok).toBe(true);
    expect([...THIRD_PARTY_ALLOWED_LICENCES]).toEqual(["MIT", "Apache-2.0", "CC0"]);
  });

  it("verifies a complete active-charter registration mandate end to end", () => {
    const result = verifyThirdPartyMandate(request(), context());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.isFrozen(result)).toBe(true);
      expect(result.charter.publisherId).toBe("sentropic-ds");
      expect(result.signerIds).toEqual([PARTNER.keyId]);
      expect(result.mandate.instance).toBe(PARTNER.instance);
      expect(result.mandate.rights).toEqual([thirdPartyRegistrationRight(LINEAGE)]);
      expect(result.envelopeDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
    expect(thirdPartyRegistrationRight(LINEAGE)).toBe("engram:register-template:ext.sentropic-ds.ui");
  });

  it("refuses absent and non-effective charters by state: not chartered, suspended, revoked, retired", () => {
    expect(codeAndPath(verifyThirdPartyMandate(request(), context(createStaticPublisherCharterStore([]))))).toBe(
      "MM_TP_PUBLISHER_NOT_CHARTERED@lineage",
    );
    const otherStore = createStaticPublisherCharterStore([charter({ publisherId: "acme", allowedLineages: ["ext.acme.ui" as ThirdPartyLineageId] })]);
    expect(codeAndPath(verifyThirdPartyMandate(request(), context(otherStore)))).toBe(
      "MM_TP_PUBLISHER_NOT_CHARTERED@lineage",
    );
    expect(
      codeAndPath(verifyThirdPartyMandate(request(), context(createStaticPublisherCharterStore([charter({ status: "suspended" })])))),
    ).toBe("MM_TP_PUBLISHER_SUSPENDED@auth.charter");
    expect(
      codeAndPath(
        verifyThirdPartyMandate(
          request(),
          context(createStaticPublisherCharterStore([charter({ status: "revoked", revocationReason: "key compromise" })])),
        ),
      ),
    ).toBe("MM_TP_PUBLISHER_REVOKED@auth.charter");
    expect(
      codeAndPath(
        verifyThirdPartyMandate(
          request(),
          context(createStaticPublisherCharterStore([charter({ status: "retired", revocationReason: "superseded" })])),
        ),
      ),
    ).toBe("MM_TP_PUBLISHER_REVOKED@auth.charter");
  });

  it("refuses a callerProvider that is not the chartered provider, whatever the mandate says", () => {
    expect(codeAndPath(verifyThirdPartyMandate(request({ callerProvider: "partner.acme" }), context()))).toBe(
      "MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.callerProvider",
    );
    expect(codeAndPath(verifyThirdPartyMandate(request({ callerProvider: "" }), context()))).toBe(
      "MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.callerProvider",
    );
  });

  it("refuses unsigned writerMandate and writerMandateId stated beside the signed envelope", () => {
    expect(
      codeAndPath(
        verifyThirdPartyMandate(
          { ...request(), writerMandate: { rights: ["engram:register-template:*"] } } as never,
          context(),
        ),
      ),
    ).toBe("MM_AUTH_MANDATE_MISSING_OR_INVALID@request.writerMandate");
    expect(
      codeAndPath(verifyThirdPartyMandate({ ...request(), writerMandateId: "mandate:tp2" } as never, context())),
    ).toBe("MM_AUTH_MANDATE_MISSING_OR_INVALID@request.writerMandateId");
  });

  it("refuses key and instance mismatches: untrusted signer, foreign actor instance, revoked key, tamper", () => {
    const untrusted = signedMandate({ by: STRANGER });
    expect(
      codeAndPath(verifyThirdPartyMandate(request({ wireEnvelope: untrusted.wireEnvelope, envelopeDigest: untrusted.envelopeDigest as never }), context())),
    ).toBe("MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.writerMandate.signatures");
    const foreignActor = signedMandate({ by: ELSEWHERE, actorInstance: "sentropic-ds-ci" });
    expect(
      codeAndPath(verifyThirdPartyMandate(request({ wireEnvelope: foreignActor.wireEnvelope, envelopeDigest: foreignActor.envelopeDigest as never }), context())),
    ).toMatch(/^MM_AUTH_MANDATE_MISSING_OR_INVALID@/);
    const wrongInstance = signedMandate({ actorInstance: "other-ci" });
    expect(
      codeAndPath(verifyThirdPartyMandate(request({ wireEnvelope: wrongInstance.wireEnvelope, envelopeDigest: wrongInstance.envelopeDigest as never }), context())),
    ).toBe("MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.writerMandate.actor.instance");
    const revoked = signedMandate({ by: REVOKED_KEY });
    const revokedCharter = createStaticPublisherCharterStore([charter({ trustedKeyIds: [REVOKED_KEY.keyId] })]);
    expect(
      codeAndPath(
        verifyThirdPartyMandate(
          request({ wireEnvelope: revoked.wireEnvelope, envelopeDigest: revoked.envelopeDigest as never }),
          context(revokedCharter),
        ),
      ),
    ).toMatch(/^MM_AUTH_MANDATE_MISSING_OR_INVALID@/);
    const good = signedMandate();
    const tampered = structuredClone(good.wireEnvelope) as unknown as Loose;
    (tampered.body as Loose).rights = ["engram:register-template:*"];
    expect(
      codeAndPath(
        verifyThirdPartyMandate(
          request({ wireEnvelope: tampered as never, envelopeDigest: good.envelopeDigest as never }),
          context(),
        ),
      ),
    ).toMatch(/^MM_AUTH_MANDATE_MISSING_OR_INVALID@/);
  });

  it("refuses wildcard and inexact registration rights, and rights for unchartered lineages", () => {
    const scope = "MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.writerMandate.rights";
    const exact = thirdPartyRegistrationRight(LINEAGE);
    const withRights = (rights: readonly string[]) => {
      const mandate = signedMandate({ rights });
      return verifyThirdPartyMandate(
        request({ wireEnvelope: mandate.wireEnvelope, envelopeDigest: mandate.envelopeDigest as never }),
        context(),
      );
    };
    expect(codeAndPath(withRights(["engram:register-template:*"]))).toBe(scope);
    expect(codeAndPath(withRights(["engram:register-template:ext.*"]))).toBe(scope);
    expect(codeAndPath(withRights(["engram:register-template:ext.sentropic-ds.*"]))).toBe(scope);
    expect(codeAndPath(withRights(["*"]))).toBe(scope);
    expect(codeAndPath(withRights([exact, "engram:register-template:*"]))).toBe(scope);
    expect(codeAndPath(withRights([exact, "*"]))).toBe(scope);
    // An empty rights list never reaches rights semantics: the closed wire schema refuses it first.
    expect(codeAndPath(withRights([]))).toMatch(/^MM_AUTH_MANDATE_MISSING_OR_INVALID@/);
    expect(codeAndPath(withRights(["session:write"]))).toBe(scope);
    expect(codeAndPath(withRights([thirdPartyRegistrationRight(OTHER_LINEAGE)]))).toBe(scope);
    expect(codeAndPath(withRights([exact, thirdPartyRegistrationRight("ext.acme.ui")]))).toBe(scope);
    expect(codeAndPath(withRights([exact, "engram:register-template:track"]))).toBe(scope);
    const wideStore = createStaticPublisherCharterStore([charter({ allowedLineages: [LINEAGE, OTHER_LINEAGE] })]);
    const wide = signedMandate({ rights: [exact, thirdPartyRegistrationRight(OTHER_LINEAGE), "session:write"] });
    expect(
      verifyThirdPartyMandate(
        request({ wireEnvelope: wide.wireEnvelope, envelopeDigest: wide.envelopeDigest as never }),
        context(wideStore),
      ).ok,
    ).toBe(true);
  });

  it("refuses provenance outside the charter: repo mismatch and non-40-hex commits", () => {
    expect(codeAndPath(verifyThirdPartyMandate(request({ provenance: provenance({ sourceRepo: "github.com/acme/other" }) }), context()))).toBe(
      "MM_TP_PROVENANCE_REPO_MISMATCH@provenance.sourceRepo",
    );
    expect(
      codeAndPath(verifyThirdPartyMandate(request({ provenance: provenance({ sourceRepo: `https://${REPO}` }) }), context())),
    ).toBe("MM_TP_PROVENANCE_REPO_MISMATCH@provenance.sourceRepo");
    expect(codeAndPath(verifyThirdPartyMandate(request({ provenance: provenance({ sourceRepo: `${REPO}.git` }) }), context()))).toBe(
      "MM_TP_PROVENANCE_REPO_MISMATCH@provenance.sourceRepo",
    );
    const commitCode = "MM_TP_PROVENANCE_COMMIT_NOT_PINNED@provenance.sourceRevision";
    for (const bad of [
      "fbabb4ff97211a50",
      "main",
      "v1.0.0",
      COMMIT.toUpperCase(),
      `${COMMIT}0`,
      "g".repeat(40),
      "",
      COMMIT.slice(0, 39),
    ]) {
      expect(
        codeAndPath(verifyThirdPartyMandate(request({ provenance: provenance({ sourceRevision: bad }) }), context())),
        bad,
      ).toBe(commitCode);
      expect(isPinnedSourceRevision(bad), bad).toBe(false);
    }
    expect(isPinnedSourceRevision(COMMIT)).toBe(true);
    expect(isPinnedSourceRevision(42)).toBe(false);
    expect(THIRD_PARTY_SOURCE_REVISION_RE.test(COMMIT)).toBe(true);
    expect(THIRD_PARTY_SOURCE_REVISION_RE.test(COMMIT.toUpperCase())).toBe(false);
  });

  it("binds a stated baseArtifactHash to the exact raw bytes digest", () => {
    const bound = signedMandate({ baseArtifactHash: RAW_SHA256 });
    const boundRequest = request({
      wireEnvelope: bound.wireEnvelope,
      envelopeDigest: bound.envelopeDigest as never,
      rawSha256: RAW_SHA256,
    });
    expect(verifyThirdPartyMandate(boundRequest, context()).ok).toBe(true);
    expect(codeAndPath(verifyThirdPartyMandate({ ...boundRequest, rawSha256: `sha256:${"b".repeat(64)}` as never }, context()))).toBe(
      "MM_DIGEST_MISMATCH@auth.writerMandate.baseArtifactHash",
    );
    const { rawSha256: _omitted, ...withoutRaw } = boundRequest;
    expect(codeAndPath(verifyThirdPartyMandate(withoutRaw, context()))).toBe(
      "MM_DIGEST_MISMATCH@auth.writerMandate.baseArtifactHash",
    );
  });

  it("reads time only from the injected clock: expiry boundaries and the wall-clock guard", () => {
    expect(codeAndPath(verifyThirdPartyMandate(request(), context(undefined, TOMORROW)))).toMatch(
      /^MM_AUTH_MANDATE_MISSING_OR_INVALID@/,
    );
    const expiring = signedMandate({ expiresAt: NOW });
    expect(
      codeAndPath(verifyThirdPartyMandate(request({ wireEnvelope: expiring.wireEnvelope, envelopeDigest: expiring.envelopeDigest as never }), context())),
    ).toMatch(/^MM_AUTH_MANDATE_MISSING_OR_INVALID@/);
    const oneLater = signedMandate({ expiresAt: "2024-03-01T12:00:00.001Z" });
    expect(
      verifyThirdPartyMandate(
        request({ wireEnvelope: oneLater.wireEnvelope, envelopeDigest: oneLater.envelopeDigest as never }),
        context(),
      ).ok,
    ).toBe(true);
    const noExpiry = signedMandate({ omitExpiry: true });
    expect(
      codeAndPath(verifyThirdPartyMandate(request({ wireEnvelope: noExpiry.wireEnvelope, envelopeDigest: noExpiry.envelopeDigest as never }), context())),
    ).toBe("MM_TP_PUBLISHER_SCOPE_VIOLATION@auth.writerMandate.body.expiresAt");
    const brokenClock: ThirdPartyAuthContext = { ...context(), clock: { now: () => "not-a-time" } };
    expect(codeAndPath(verifyThirdPartyMandate(request(), brokenClock))).not.toBe("ok");
  });

  it("keeps the 40 metamodel codes and built-in lineages untouched and emits only admitted codes", () => {
    expect(METAMODEL_DIAGNOSTIC_CODES).toHaveLength(40);
    expect([...VALID_LINEAGES]).toEqual(["archi", "h2a", "track", "engram"]);
    const allowed = new Set<string>([
      ...THIRD_PARTY_DIAGNOSTIC_CODES,
      "MM_AUTH_MANDATE_MISSING_OR_INVALID",
      "MM_DIGEST_MISMATCH",
      "MM_SYNTAX_NON_PLAIN_OBJECT",
    ]);
    const probes = [
      verifyThirdPartyMandate(request(), context(createStaticPublisherCharterStore([]))),
      verifyThirdPartyMandate(request({ callerProvider: "partner.acme" }), context()),
      verifyThirdPartyMandate(request({ provenance: provenance({ sourceRevision: "main" }) }), context()),
      verifyThirdPartyMandate(request(), { ...context(), clock: { now: () => "not-a-time" } }),
    ];
    for (const probe of probes) {
      expect(probe.ok).toBe(false);
      if (!probe.ok) expect(allowed.has(probe.diagnostic.code), probe.diagnostic.code).toBe(true);
    }
    for (const code of METAMODEL_DIAGNOSTIC_CODES) expect(THIRD_PARTY_DIAGNOSTIC_CODES).not.toContain(code);
  });

  it("keeps charter.ts and auth.ts within the 150 counted-line cap, zero-load and wall-clock free", () => {
    for (const [url, name] of [
      [charterUrl, "charter.ts"],
      [authUrl, "auth.ts"],
    ] as const) {
      const text = readFileSync(url, "utf8");
      expect(countedLines(text), name).toBeLessThanOrEqual(150);
      expect(text, name).not.toMatch(/\bimport\s*\(|\brequire\s*\(|\beval\s*\(|new\s+Function\b/);
      expect(text, name).not.toMatch(/Date\.now\s*\(|new\s+Date\s*\(|performance\.now\s*\(/);
    }
  });
});



