# Third-Party Lineage Registration Specification (`SPEC_ENGRAM_THIRD_PARTY_LINEAGE_REGISTRATION`)

- **Document ID:** `engram.spec.third-party-lineage-registration/v1`
- **Status:** Owner decisions recorded 2026-12-21 (§11.0). Ready for implementation lots `TP-0` onward.
- **Repository:** `@sentropic/engram` `0.35.0` (`package.json:2-3`), branch `design/third-party-lineage-registration`, commit `89ce5db51a606326377f12c81afa50f2ed0f8b75` (public).
- **Companions:** `spec/SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md` (Spec 0); `spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md` (G0).
- **Constraints:** Node.js / TypeScript / Vitest only; zero Python; every new production file `<= 150` counted lines, and modifications to already-oversized files limited to stated net-neutral/negative deltas (§12). No secrets, no local user home paths, no customer/insurer/aircraft names. Unverified claims are marked **`unverified`**.

---

## 0. Context, Scope, Verified Baseline, and Unverified Claims

### 0.1 Closed Lineage List Today

`engram`'s lineage registry enforces a closed four-member set (`archi`, `h2a`, `track`, `engram`):

| Layer | Exact Site | Current Behavior |
| :--- | :--- | :--- |
| Type union | `src/metamodel-contracts.ts:5` | `LineageId = "archi" \| "h2a" \| "track" \| "engram"` |
| Runtime set | `src/metamodel/validate-common.ts:57` | `VALID_LINEAGES` holds only those 4 strings |
| Sole authors | `src/lineage-registry/ports.ts:29-34` | `LINEAGE_SOLE_AUTHOR_PROVIDER`: `track`, `h2a`, `archi`, `engram` |
| Delegated rights | `src/lineage-registry/ports.ts:37-40` | `LINEAGE_REGISTRATION_RIGHTS`: `track`, `h2a` only |
| Identity gate | `src/metamodel/validate-syntax.ts:154-174` | Rejects lineages outside `VALID_LINEAGES` (`MM_IDENTITY_MISSING_REQUIRED`) |
| Auth gate | `src/metamodel/validate-auth.ts:131-217` | Branches only on `"track" \| "h2a"` vs `"archi" \| "engram"` |
| Composition gate | `src/metamodel/validate-composition.ts:69-72` | Rejects pin lineages outside `VALID_LINEAGES` |
| Registry store | `src/lineage-registry/store.ts:379,530-537,559,822-833` | `LINEAGE` spec, `ROW` schema, and `isDelegated` are closed to 4 values |
| Verdict ledger | `src/lineage-registry/verdict-ledger.ts:430-433` | `LINEAGE_SPEC` accepts only `VALID_LINEAGES` |
| Session adapter | `src/session-extraction-adapter.ts:400,411` | `checkEnvelope`/`checkDiagnostic` accept only `VALID_LINEAGES` |

Partner teams authoring ontologies outside `engram` cannot register lineages, cannot be pinned via `composed_lineage_pins`, and cannot be queried across lineages without widening core unions per partner or copying foreign profiles into `engram/profiles/`.

### 0.2 Motivating External Partner Ontologies

1. **Sentropic Ecosystem Ontology** (sentropic-led, `engram` partner) — **`unverified`**: no repo path, profile file, schema, or digest was present in the inspected workspace. Modeled here as a chartered partner lineage (§1.4, §2).
2. **Design System `ui@1`** (`sentropic-ds:ui@1`, read-only inspection) — the design-system `ui-ontology` is on the design system's `origin/main` (commit `080d72fc8e2526c3bd7d6569899b3a94399ae779`), profile byte-identical to the inspected one (`rawSha256` `689f9b5f...`, matching `profile-pin.json`). Also observed at `sent-tech-design-system/.site-marketing-wt/packages/ui-ontology/` (branch `feat/site-marketing-primitives-r5`, commit `fbabb4ff97211a50a26673c9fbc9e7c9c55b8333`).
   - Observed: `profiles/ui/v1/profile.yaml` (`1999` lines; `20` node types, `30` relation types), `profile-pin.json`, `src/node-id.ts` (`uiNodeId`), `scripts/verify-engram.mjs`, `package.json` (`@sentropic/ui-ontology` `0.0.0`, `private: true`, `MIT`), `README.md`.
   - Withheld registration: `profiles/ui/v1/profile.yaml:1174-1179,1956-1959` and `README.md:21-24` withhold `engram` catalogue registration on **two** conditions: (1) a third-party registration contract, and (2) cluster-mesh discovery. This lot lifts **only the first** condition (the third-party contract); the second (cluster-mesh discovery) **remains**.
   - Verified gaps vs `engram` `0.35.0`: pinned to `engram` `0.27.0` (`566cbbd4b214bb89fa5899b1b8ea0f772042b414`, `profile-pin.json:2-6`); omits `metamodel_version: "engram.metamodel/v1"`; uses `version: "1"` instead of SemVer `"1.0.0"`; uses `{ source, target, status }` cardinality (`profile.yaml:1197-1209`), which fails `validateRelationCardinality` (`src/profile-validate.ts:19-44`, invoked only when `metamodel_version === "engram.metamodel/v1"` at `src/ontology-profile.ts:450`); uses `presentation_vocabulary: diagram-notation@1` and per-relation `presentation` (outside `hashOntologyPresentation`, `src/ontology-profile.ts:656-665`); declares `no_cross_emission` (`profile.yaml:1270-1272,1950-1953`) and describes `engram`-authored `ui-bridge@1` (`profile.yaml:1878-1940`).
   - Legacy `0.27.0` pins (`profile-pin.json:20-40`): `profileHash` `90aa64383475611882a57ca6a739f418dc5a4e7fba2b56df541434b65ef442de`, `parsedHash` `b31716eba96b3b87ba1997ad17c01d8d5aa1fd6513d1821c831d2e6a84ebf728`, `bundleDigest` `8decbdeba380c239875fa9c90ff7568528d9e8242687b9734925b804aa730afd`, `rawSha256` `689f9b5f07387d4c89153c16febdcf112acfae249cb82edfd2a941a03888b24d`. Post-amendment `engram.metamodel/v1` digests are **`unverified`**.
3. **Presentation / Communication-Support Profile** (drafted in another repository) — the presentation profile draft **exists** in another repository: `16` node types, `22` relation types, publisher label `sentropic-pres` (**provisional** — the repository's visibility is unverified, so its local path is deliberately not cited here). `sent-tech-design-system/scratchpad/vision/presentation-ontology/` was empty on disk in the inspected checkout; the draft was inspected read-only in a separate repository.
4. **A private domain ontology from another project** — exists as a partner case; no identifier, lineage name, or publisher name is recorded here (private; see the OPEN licence-mandate item in §13).

### 0.3 Additional Verified Code Facts in `engram`

1. **`v1` vs `0.1.0` tag asymmetry:** `src/metamodel/validate-common.ts:20-48` and `src/ontology-guardian/digests.ts:132,144-164` accept both `"engram.metamodel/v1"` and `"engram.metamodel/0.1.0"`, whereas `src/ontology-profile.ts:387,449,578,588,617,675,720,735` checks only `"engram.metamodel/v1"`.
2. **Empty `node_types` blocks bridges (two distinct sites):** `validateOntologyProfile` pushes a plain string error at `src/ontology-profile.ts:384-386`, while the `MM_NODE_EMPTY_SET` code (`src/metamodel/diagnostics.ts:23`) is emitted by `src/metamodel/validate-nodes.ts:390` and `src/metamodel/semver-gate.ts:538`. Relation-only bridge profiles require an explicit carve-out that exempts **both** paths (§4.7), or registration fails in the metamodel gate even if `validateOntologyProfile` passes.
3. **G0 `EXT` family lacks a payload discriminant:** `AdmissionFamily` and `FAMILY_RECEIPTS` (`src/ontology-guardian/admission.ts:48,116-120`) and `Receipt` (`src/ontology-guardian/catalog.ts:385-391`) already define `"EXT"` (`family-corpus`), while `OntologyPayloadBase` (`src/ontology-guardian/catalog.ts:302-308`) notes no family field exists in the closed §5.3 payload table even though `licenceClosure`/`coverage` are required iff `EXT`.
4. **`registry/entries.v1.json` baseline:** Holds 4 entries: `sentropic.engram.memory` (`mcp`, lines 7-8), `sentropic.engram.app-context` (`ontology`, lines 306-307), `engram-diagram-intents-1` (`ontology-intent-catalog`, lines 426-427 — outside `RegistryKind` at `src/ontology-guardian/catalog.ts:19`), and `sentropic.engram.togaf` (`ontology`, lines 475-476). Left byte-identical (§8).
5. **Local precedents:** `QUALIFIED_EXT_KEY_RE` (`src/ontology-guardian/companion-publication.ts:95`) sets a lowercase dot-segmented convention; `effectiveSeverityOf` (`src/ontology-guardian/admission.ts:402-411`) defines rule-sheet severity vocabularies only for `diagram-profile` and `engram-profile`; `entry.publisher` is never authentication (`SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:686`); zero-load invariant `FX-CAT-PUB` (`SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:695`) forbids loading ontology code during register/catalog calls.
6. **Input & clock bounds:** `src/lineage-registry/store.ts:126-132,276-336,941-962` enforces `MAX_DEPTH = 256`, `MAX_SIZE = 2 ** 23`, `MAX_TEXT = 2 ** 16`, `MAX_BYTES = 2 ** 23`, rejects `__proto__`/proxies/accessors/symbols/lone surrogates, reads time solely from `LineageRegistryClock`, and re-validates every stored row in `hydrate` (`:1338`).
7. **Cluster-mesh discovery:** Referenced by `spec/memory/contracts/engram-cluster-mesh.md`; federated runtime discovery is **`unverified`** and out of scope here.

### 0.4 Architecture Overview

```mermaid
flowchart LR
  subgraph Builtin["engram Repo (Built-in)"]
    ARCHI["archi (archi@1 immutable, archi@2)"]
    ENG["engram (app-context, togaf)"]
    BR["Bridge Profiles (lineage: engram)\ne.g. ui-bridge@1"]
  end
  subgraph Delegated["h2a Repo (Delegated)"]
    TRK["track (sentropic.track)"]
    H2A["h2a (sentropic.h2a)"]
  end
  subgraph Partners["Partner Repos (Source + Instances)"]
    ECO["Sentropic Ecosystem (unverified)"]
    DS["DS ui@1 (packages/ui-ontology)"]
    PRES["Presentation Profile (unverified)"]
    INST["Instances (stay in source repos)"]
  end
  subgraph Core["engram Third-Party Gate & Catalog"]
    CH["Charter Store + Trust Root"]
    VAL["Pure Admission Gate (zero-load)"]
    REG["Immutable Lineage Registry"]
    QRY["Cross-Lineage Query Port"]
  end
  ECO & DS & PRES -- "signed mandate + pinned commit/sha256" --> VAL
  CH --> VAL --> REG
  ARCHI & ENG & TRK & H2A & BR --> REG --> QRY
  INST -. "extractor ingest, NOT registry" .-> QRY
```

**Registration-hold scope:** the `ui@1` draft withholds `engram` catalogue registration on two conditions — (1) a third-party registration contract and (2) cluster-mesh discovery. This lot lifts **only the first** (the third-party contract); the second (cluster-mesh discovery) **remains** and is out of scope here (§0.3 item 7, U6).

**Storage boundary:** the *engram Git repository* (this repo: source code, charters as Git-reviewed static records, `registry/entries.v1.json`) is distinct from the *registry storage* behind `LineageRegistryStoragePort` (`src/lineage-registry/ports.ts:189`; today only the in-memory adapter exists, `createInMemoryLineageRegistryStorage`, `src/lineage-registry/store.ts:1694`). Pinned rows go to **registry storage**, never to the Git repository (§7).

### 0.5 Non-Goals

Does not alter `archi`/`h2a`/`track`/`engram` semantics or digests; author partner schemas or extractors; define `cluster-mesh` wire protocols; copy partner profiles/instances into `engram`; or execute partner code inside `engram`.

---

## 1. Lineage Identity and Namespace

### 1.1 Disjoint Built-In and Third-Party Types

To preserve existing exhaustive checks unmodified (§8), `LineageId` stays the exact 4-member union while third-party lineages use a branded type (`OD-1` Option A):

```ts
// status: proposed
export type BuiltinLineageId = "archi" | "h2a" | "track" | "engram";
export type ThirdPartyLineageId = `ext.${string}` & { readonly __brand: "ThirdPartyLineageId" };
export type AnyLineageId = BuiltinLineageId | ThirdPartyLineageId;
```

The three aliases above are declared in `src/lineage-registry/third-party/contracts.ts` (lot TP-0), not in `src/metamodel-contracts.ts`, which `tests/metamodel-contracts.test.ts` freezes at exactly 6 declarations; `src/metamodel-contracts.ts` is therefore left untouched.

Narrowed subsystems (`TrackTemplateRef` at `src/lineage-registry/verdict-ledger.ts:456`, `H2A_LINEAGE_ID` at `src/h2a-lineage/contracts.ts:32`, and `track-pr-slice` / `h2a-harness-overlay` at `src/metamodel/validate-projections.ts:411,482`) stay bound to `BuiltinLineageId`.

### 1.2 Syntax Grammar (Normative, `OD-1` Option A)

```text
THIRD_PARTY_LINEAGE_RE = /^ext\.[a-z][a-z0-9]{1,30}(?:-[a-z0-9]{1,30})*\.[a-z][a-z0-9]{0,30}(?:-[a-z0-9]{1,30})*$/
```

Rules:
- **Prefix & shape:** Literal `"ext."` followed by `<publisher>.<domain>` (3 segments total), aligning with G0 `EXT` (`src/ontology-guardian/admission.ts:48`).
- **Alphabet:** Lowercase ASCII `[a-z0-9-]` only; segments start with `[a-z]`; no `--`, no trailing `-`. Eliminates case-folding and Unicode homoglyphs/confusables.
- **Bounds:** Total length `<= 96`; `<publisher>` `2..32` chars; `<domain>` `1..32` chars.
- **Bounds enforcement:** the regex alone does not enforce the length bounds above; the identity stage (lot TP-1) enforces them via the constants `THIRD_PARTY_PUBLISHER_MAX_LENGTH = 32` and `THIRD_PARTY_LINEAGE_MAX_LENGTH = 96`.
- **Delimiters forbidden:** No `:`, `/`, `\`, `_`, `@`, `#`, `\0`, whitespace, or control chars — prevents injection in `registryKey` (`src/metamodel/validate-common.ts:208`), `<importAlias>:<TypeId>` (`src/metamodel/validate-composition.ts:225`), and canonical refs.
- **No coercion:** `raw === raw.normalize("NFC")` and exact regex match; never `.trim()` or lowercase silently.

`THIRD_PARTY_LINEAGE_RE` is a fixed constant compiled into `engram`, not partner-supplied input, so it is outside `validateRegexPattern`'s scope by construction (`src/metamodel/validate-common.ts:794` applies to profile-authored patterns only). The regex is linear — no nested quantifiers, no quantified alternation with overlapping first characters — so ReDoS risk is negligible; this is stated explicitly rather than left to audit.

### 1.3 Collision Prevention and Reserved Names

1. **Built-in collision:** Exact `"archi"`, `"h2a"`, `"track"`, `"engram"` (or any ID lacking `"ext."`) refuse with `MM_TP_LINEAGE_COLLISION_BUILTIN`.
2. **Reserved `<publisher>` tokens** (checked both verbatim and after stripping hyphens/digits and folding `0->o, 1->l|i, 3->e, 5->s`):
   - Built-ins/families: `archi`, `archimate`, `h2a`, `track`, `trk`, `engram`, `eng`, `graphify`, `mem`, `memory`, `hrn`, `rpk`, `dia`, `mech`, `d2d`.
   - Governance/runtime: `system`, `core`, `meta`, `metamodel`, `bridge`, `bridges`, `internal`, `builtin`, `default`, `global`, `local`, `root`, `admin`, `owner`, `control`, `mandate`, `registry`, `catalog`, `catalogue`, `public`, `private`, `ext`, `self`, `test`, `tests`, `example`, `sample`, `mock`, `stub`, `null`, `undefined`, `true`, `false`, `prototype`, `constructor`, `proto`, `tostring`, `valueof`.
   - Spoof prefixes `archi-*`, `engram-*`, `track-*`, `h2a-*` refuse unless explicitly chartered. `"sentropic"` and `"sentropic-ds"` are **not** pre-granted; each requires an explicit charter (§2.2).
3. **Reserved `<domain>` tokens:** `internal`, `admin`, `bridge`, `bridges`, `registry`, `catalog`, `meta`, `root`, `default`, `all`, `latest`. The `bridge`/`bridges` reservation means partner-authored bridge lineages (including the **OPEN** `ext.* <-> ext.*` and private-lineage bridge cases of §4.7 item 4) must use a non-reserved `<domain>`.
4. **Key & ref syntax:** `(lineage, templateId, templateVersion)` is unique globally; `templateId` uses `TEMPLATE_ID_RE` (`src/metamodel/validate-common.ts:59`); `canonicalRef` is `<lineage>:<templateId>@<templateVersion>`.
5. **`importAlias` anti-shadowing:** `importAlias` matching a built-in lineage name while pinning a different lineage refuses (`MM_TP_IMPORT_ALIAS_SHADOW`).

### 1.4 Mapping of Motivating Partner Streams

| Partner Stream | Proposed `lineage` | `templateId` | Initial Version | Status |
| :--- | :--- | :--- | :--- | :--- |
| Sentropic ecosystem | `ext.sentropic.ecosystem` | `ecosystem` *(illustrative)* | `unverified` | `unverified` |
| Design system `ui@1` | `ext.sentropic-ds.ui` | `ui` | `1.0.0` (from `"1"`) | Draft verified (`node-id.ts` prefixes unchanged) |
| Presentation profile | `ext.sentropic.presentation` *(illustrative)* | `presentation` *(illustrative)* | `unverified` | Draft exists in another repository (`16` node types, `22` relation types); publisher label `sentropic-pres` **provisional**; repository visibility `unverified` |

`ui@1`'s G0 display `namespace`/`owner` may retain `"sentropic-ds"` while its registry key uses `lineage: "ext.sentropic-ds.ui"`.

---

## 2. Publisher Identity, Authorization, and Provenance

### 2.1 Sole-Author Invariant and Non-Wildcard Rights

- **One charter owns one lineage.** No other partner, dreaming job, `h2a` overlay, or unattributed caller may register or retire versions in it.
- **Exact rights only:** Registration in lineage `L` requires exact right `engram:register-template:<L>`. Wildcards (`engram:register-template:*`, `ext.*`, `ext.sentropic-ds.*`) refuse (`MM_TP_PUBLISHER_SCOPE_VIOLATION`).
- **Mutual isolation:** Partner mandates never write built-in lineages; `sentropic.track`/`sentropic.h2a` mandates never write `ext.*` unless named in that charter.
- **Ownership transfer:** Requires a governance-signed charter revision revoking the prior publisher's write right (with dual acknowledgement unless revoked for security). Historical rows keep their original `publisherId`.

### 2.2 Publisher Charter (`ThirdPartyPublisherCharter`)

Under recommended `OD-2` Option A, charters live as Git-reviewed static records loaded offline with zero network I/O:

```ts
// status: proposed — No private keys, tokens, emails, or customer names
export type PublisherCharterStatus = "active" | "suspended" | "revoked" | "retired";

export interface ThirdPartyPublisherCharter {
  readonly schema: "engram.third-party-publisher-charter/v1";
  readonly publisherId: string;                     // Matches <publisher> segment
  readonly callerProvider: string;                  // Exact attribution, e.g. "partner.sentropic-ds"
  readonly actorInstance: string;                   // Expected envelope.actor.instance
  readonly allowedLineages: readonly ThirdPartyLineageId[];
  readonly allowedSourceRepos: readonly string[];   // Canonical host/org/repo (no scheme/creds/.git)
  readonly trustedKeyIds: readonly string[];        // Resolved via H2AMandateTrustRootPort
  readonly licenceAllowlist: readonly ("MIT" | "Apache-2.0" | "CC0")[];
  readonly defaultVisibility: "public" | `private:${string}`;
  readonly maxTemplateBytes: number;                // <= 2 ** 23
  readonly status: PublisherCharterStatus;
  readonly charteredAtIso: string;                  // YYYY-MM-DDTHH:mm:ss.sssZ
  readonly governanceRef: string;
  readonly revocationReason?: string;
}
```

Invariants: every `allowedLineages` entry matches `publisherId`; `"active"` charters have non-empty `trustedKeyIds` resolving to non-revoked Ed25519 SPKI PEM keys (`src/lineage-registry/ports.ts:118-120`) scoped to `actorInstance`; public charters have a non-empty subset of `["MIT", "Apache-2.0", "CC0"]` (G0 §5.3, `SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:717`). Because the charter type already restricts `licenceAllowlist` to those three, the §4.8 intersection `licenceClosure ⊆ {MIT, Apache-2.0, CC0} ∩ charter.licenceAllowlist` is always the allowlist itself — it never widens it.

### 2.3 Synchronous Mandate Verification Chain

Reusing `verifySignedH2AMandate` (`src/lineage-registry/store.ts:907`) and closed `ENVELOPE` schema (`:422`):
1. One charter matches `lineage` (`MM_TP_PUBLISHER_NOT_CHARTERED`).
2. `charter.status === "active"` (`MM_TP_PUBLISHER_SUSPENDED` / `MM_TP_PUBLISHER_REVOKED`).
3. `request.callerProvider === charter.callerProvider` (`entry.publisher.packageName` never authenticates).
4. Valid `wireEnvelope` (no unsigned `writerMandate`/`writerMandateId`), every Ed25519 signature verifies over RFC 8785 signing bytes, signer `by` in `charter.trustedKeyIds` and non-revoked in `trustRoot`, `actor.instance === charter.actorInstance`, `expiresAt > clock.now()` (`LineageRegistryClock` only).
5. `body.rights` holds exact `engram:register-template:${lineage}`, zero wildcards, zero unchartered lineage rights.
6. `provenance.sourceRepo` matches an exact entry in `charter.allowedSourceRepos` (`MM_TP_PROVENANCE_REPO_MISMATCH`).
7. If `wireEnvelope.baseArtifactHash` is present, it equals `rawSha256`, binding the signature to the exact file bytes.

### 2.4 Tightened Provenance (`ThirdPartyProvenance`)

```ts
// status: proposed
export interface ThirdPartyProvenance {
  readonly sourceRepo: string;                      // Matches charter.allowedSourceRepos
  readonly sourcePath: string;                      // canonicalizeConfinedPath-clean POSIX relative path
  readonly sourceRevision: string;                  // Exact /^[0-9a-f]{40}$/ Git commit SHA
  readonly sourceTag?: string;                      // Informational only
  readonly validatorPin: { readonly packageName: "@sentropic/engram"; readonly version: string; readonly commitSha: string };
  readonly licenceClosure: { readonly licences: readonly ("MIT" | "Apache-2.0" | "CC0")[]; readonly closureDigest: string };
  readonly coverage: { readonly declaredLimits: string; readonly coverageDigest: string };
}
```

Branch names, tags, short SHAs, or file hashes in `sourceRevision` refuse (`MM_TP_PROVENANCE_COMMIT_NOT_PINNED`), avoiding the legacy `app-context@1` shortcut (`src/ontology-guardian/app-context-registry.ts:260`). `sourcePath` passes `canonicalizeConfinedPath` (`src/metamodel/validate-projections.ts:152`).

---

## 3. Registration Record and Pinning

### 3.1 Distinct, Non-Interchangeable Pins

Per G0 §7.1 (`SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:914-926`) and Spec 0 §2.4 (`SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md:533-544`):

| Pin / Digest | Format | Preimage / Function | Changes When |
| :--- | :--- | :--- | :--- |
| **`sourceCommit`** | `/^[0-9a-f]{40}$/` | Partner Git commit SHA (`provenance.sourceRevision`) | New commit |
| **`rawSha256`** | `sha256:<64 hex>` | Exact UTF-8 file bytes (`src/lineage-registry/store.ts:1220`) | Any byte/formatting/`x_*` change |
| **`profileHash`** (`templateDigestSha256`) | `sha256:<64 hex>` | RFC 8785 JCS semantic projection (`semanticProfileDigest`, `src/ontology-guardian/digests.ts:141`) — includes `cardinality`, excludes `presentation`/`visual_encoding`/`sourcePath`/`profile_hash` | Any semantic edit |
| **`presentationDigest`** | `sha256:<64 hex>` | `hashOntologyPresentation` (`src/ontology-profile.ts:656`) | `visual_encoding` or root `presentation` edit |
| **`pinsDigest`** | `sha256:<64 hex>` | `pinsDigestOf` (`src/ontology-guardian/digests.ts:101`) | Self/composed pin, order, or mapping change |
| **`bundleDigest`** | `sha256:<64 hex>` | `computeBundleDigest` (`src/profile-bundle.ts:186` definition, `:564` call site) or `composedBundle` (`store.ts:1154`) | Normalized projection or bindings change |
| **`entryDigest`** *(external)* | `<64 hex>` | `entryDigestOf` (`src/ontology-guardian/digests.ts:362`), never self-embedded | Any metadata, lifecycle, or receipt change |

### 3.2 `ThirdPartyLineageStoredRow` (Schema V2)

Existing 21-column `LineageRegistryStoredRow` rows (`src/lineage-registry/ports.ts:145-170`, `src/lineage-registry/store.ts:559`) remain untouched (`registrySchemaVersion: 1` implicit). Third-party rows carry `registrySchemaVersion: 2`:

```ts
// status: proposed
export type TemplateLifecycleState =
  | "draft" | "published" | "deprecated" | "superseded" | "retired" | "suspended" | "revoked";

export interface CoReviewSignoff {
  readonly lineage: AnyLineageId;
  readonly reviewerProvider: string;
  readonly envelopeDigest: Sha256Digest;
  readonly signedAtIso: string;
}

export interface ThirdPartyLineageStoredRow {
  readonly registrySchemaVersion: 2;
  readonly lineage: ThirdPartyLineageId;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly metamodelVersion: "engram.metamodel/v1" | "engram.metamodel/0.1.0";
  readonly profileRole: "domain" | "bridge";
  readonly family: "EXT";
  readonly publisherId: string;
  readonly charterDigest: Sha256Digest;
  readonly visibility: "public" | `private:${string}`;
  readonly lifecycle: TemplateLifecycleState;
  readonly deprecatedReason?: string;
  readonly deprecatedAtIso?: string;
  readonly supersededBy?: Pin;
  readonly migrationRef?: string;
  readonly revocationReason?: string;
  readonly templateDigestSha256: Sha256Digest;
  readonly presentationDigest: Sha256Digest;
  readonly rawSha256: Sha256Digest;
  readonly pinsDigest: Sha256Digest;
  readonly bundleDigest: Sha256Digest;
  readonly mappingDigestSha256: Sha256Digest | null;
  readonly parentPin: Pin | null;
  readonly mappingPin: Pin | null;
  readonly composedLineagePins: readonly CrossLineageCompositionPin[];
  readonly nodeTypeIds: readonly string[];          // Empty iff profileRole === "bridge"
  readonly locked: false;
  readonly pinnedRawBytes: Uint8Array | null;       // OD-4 Option A: present for public (<= 8 MiB); null allowed for private
  readonly pinnedBundleJson: string;                // Bindings-only; zero instance data
  readonly provenance: ThirdPartyProvenance;
  readonly writerMandate: H2AMandateEnvelope;
  readonly admissionReceipts: readonly Receipt[];
  readonly coReviewSignoffs: readonly CoReviewSignoff[];
  readonly registeredAtIso: string;
  readonly originTxId: string;
}
```

Lifecycle transitions append audited lifecycle events (updating external `entryDigest`, never `pinnedRawBytes`, `rawSha256`, or `profileHash`, per G0 §5.3).

### 3.3 Illustrative `ui@1` Draft Record (Not Admitted)

Values below come from `profile-pin.json:2-40` (measured on `engram` `0.27.0`); post-amendment `engram.metamodel/v1` values and remote repo URL are **`unverified`**:

```json
{
  "registrySchemaVersion": 2,
  "lineage": "ext.sentropic-ds.ui",
  "templateId": "ui",
  "templateVersion": "1.0.0",
  "metamodelVersion": "engram.metamodel/v1",
  "profileRole": "domain",
  "family": "EXT",
  "publisherId": "sentropic-ds",
  "visibility": "public",
  "lifecycle": "draft",
  "rawSha256": "sha256:689f9b5f07387d4c89153c16febdcf112acfae249cb82edfd2a941a03888b24d",
  "templateDigestSha256": "unverified:remeasure-v1 (legacy-0.27.0=90aa64383475611882a57ca6a739f418dc5a4e7fba2b56df541434b65ef442de)",
  "presentationDigest": "unverified:remeasure-hashOntologyPresentation",
  "bundleDigest": "unverified:remeasure-v1 (legacy-0.27.0=8decbdeba380c239875fa9c90ff7568528d9e8242687b9734925b804aa730afd)",
  "provenance": {
    "sourceRepo": "unverified:remote-repo-id",
    "sourcePath": "packages/ui-ontology/profiles/ui/v1/profile.yaml",
    "sourceRevision": "fbabb4ff97211a50a26673c9fbc9e7c9c55b8333",
    "validatorPin": { "packageName": "@sentropic/engram", "version": "0.27.0", "commitSha": "566cbbd4b214bb89fa5899b1b8ea0f772042b414" },
    "licenceClosure": { "licences": ["MIT"], "closureDigest": "unverified:compute" },
    "coverage": { "declaredLimits": "20 node types, 30 relation types; bindings-only.", "coverageDigest": "unverified:compute" }
  }
}
```

---

## 4. Admission Gate

Pure, fail-closed pipeline (never repairs input, never synthesizes defaults, never reads wall clock, never performs network I/O, never executes partner code):

### 4.1 Ordered Stages

| Stage | Verification | Reused Module | Primary Refusal Codes |
| :--- | :--- | :--- | :--- |
| 1. Boundary | Plain data, no proxies/accessors/symbols/`__proto__`, UTF-8, `MAX_DEPTH=256`, `MAX_SIZE=2**23`, `MAX_TEXT=2**16`, bytes `<= min(charter.maxTemplateBytes, MAX_BYTES)` | `readPlain`/`readRecord`/`readSource` (`src/lineage-registry/store.ts:276,326,962`) | `MM_SYNTAX_*` |
| 2. Namespace | `THIRD_PARTY_LINEAGE_RE`, NFC, reserved/confusable check (§1.2–§1.3) | `third-party/identity.ts` | `MM_TP_LINEAGE_*` |
| 3. Charter & Auth | Active charter, `callerProvider`, `actorInstance`, Ed25519 via `trustRoot`, `expiresAt > clock.now()`, exact right, `sourceRepo`, 40-hex commit (§2.3–§2.4) | `verifySignedH2AMandate` (`store.ts:907`) | `MM_TP_PUBLISHER_*`, `MM_TP_PROVENANCE_*`, `MM_AUTH_*` |
| 4. Metamodel v1 | Duplicate-key-free parse (`findDuplicateKey`, `src/ontology-profile.ts:309-313`), `parseOntologyProfile` (`:314`), `validateOntologyProfile` (`:329`), `isMetamodelV1Tag` (no cross-tag replay), `cardinality`, `presentation` object, zero `linking.normalize.fn` | `parseOntologyProfile`/`validateOntologyProfile`/`hashOntologyPresentation` (`src/ontology-profile.ts:314,329,656`), `validateRelationCardinality` (`src/profile-validate.ts:19`), `validateTemplateAgainstMetamodel` (`src/metamodel/validate.ts:26`) | `MM_IDENTITY_*`, `MM_VERSION_NOT_EXACT_SEMVER`, `MM_REL_INVALID_CARDINALITY`, `MM_NODE_UNSUPPORTED_LINKING_FN`, `MM_TP_TAG_MISMATCH` |
| 5. Digests | Recompute `rawSha256`, `profileHash`, `presentationDigest`, `pinsDigest`, `bundleDigest`; verify caller assertions | `digests.ts:101,141,152`, `computeBundleDigest` (`src/profile-bundle.ts:186` definition, `:564` call site) | `MM_DIGEST_MISMATCH` |
| 6. `no_cross_emission` | Profile, projection, and extraction isolation (§4.5) | `validateFileProjectionsAndOverlay` (`src/metamodel/validate-projections.ts:551`), `validateProfileExtraction` (`src/profile-validate.ts:691`) | `MM_TP_CROSS_EMISSION_FORBIDDEN`, `MM_FILE_SHAPE_LINEAGE_FORBIDDEN`, `MM_COMPOSE_EXTERNAL_TYPE_REDEFINITION` |
| 7. Composition | `composed_lineage_pins` exact SemVer, digest, active target, DAG (`<= 1024`), core inversion guard, alias check (§4.6) | `validateComposedLineagePins` (`src/metamodel/validate-composition.ts:183`), `validateCrossLineageComposition` (`src/metamodel/composition.ts:134,234`) | `MM_COMPOSE_*`, `MM_TP_PIN_TARGET_REVOKED`, `MM_TP_CORE_DEPENDENCY_INVERSION`, `MM_TP_IMPORT_ALIAS_SHADOW` |
| 8. Bridge Rules | If `profileRole === "bridge"`: `node_types: {}`, `>= 2` distinct lineages, external endpoints only, co-review (§4.7) | `third-party/bridge.ts` | `MM_TP_BRIDGE_*` |
| 9. SemVer | `parent_pin`, `PATCH`/`MINOR`/`MAJOR`, `MappingFile` on renames, idempotent vs conflict (§5.1) | `validateVersionProgression` (`src/metamodel/validate-versioning.ts:616`), `evaluateSemVerGate` | `MM_VERSION_*` |
| 10. G0 `EXT` Gate | `family: "EXT"`, `family-corpus` receipt (`retained-check`, `pass`, `resolved`), `licenceClosure`, `coverage` (§4.8) | `checkAdmission` (`src/ontology-guardian/admission.ts:473`), `checkProfilePayloadCoherence` (`:974`) | `MM_TP_LICENCE_NOT_ALLOWED`, `MM_TP_COVERAGE_MISSING`, `missing-receipt` |
| 11. D7 Privacy | Deny-list screen of non-exempt strings/keys (mandatory for public entries) | `validatePrivacyDenylist` (`src/metamodel/validate-privacy.ts:74`) | `MM_PRIVACY_DENYLIST_VIOLATION` |
| 12. Persist + Verify | Atomic write + immediate `fetchRecord` + `hydrate` read-back | `persist`/`hydrate` (`store.ts:1338,1488`) | `refused-integrity-mismatch` |

### 4.2 Zero-Load Invariant

No `import()`, `require()`, `eval()`, `new Function()`, child process, or `linking.normalize.fn` execution occurs anywhere during registration, validation, or catalogue listing (`FX-CAT-PUB`). Receipts are data-only attestations produced by partner CI.

### 4.3 `engram.metamodel/v1` vs `0.1.0` Harmonization

Route all strict `=== "engram.metamodel/v1"` checks in `src/ontology-profile.ts:387,449,578,588,617,675,720,735` through a shared `isMetamodelV1Tag(tag)` accepting both `"engram.metamodel/v1"` and `"engram.metamodel/0.1.0"` without rewriting the authored tag before hashing. The helper lives in a new small module (`src/metamodel/metamodel-version-tag.ts`, est. `~15` counted lines) so the `ontology-profile.ts` edit is pure call-site substitution: eight same-line replacements plus one import line, net `+1` counted line. `verifyMetamodelDigest` (`src/ontology-guardian/digests.ts:152`) continues rejecting cross-tag replays (`MM_TP_TAG_MISMATCH`).

### 4.4 Relation Cardinality Reconciliation

`validateRelationCardinality` (`src/profile-validate.ts:19-44`) enforces `{ out?: { min, max }, in?: { min, max } }`. For `ui@1`'s `{ source, target, status }` draft (`profiles/ui/v1/profile.yaml:1197-1209`), end-multiplicity maps as: `source` -> `in` (how many sources per target), `target` -> `out` (how many targets per source), with `"1"` -> `{ min: 1, max: 1 }`, `"0..1"` -> `{ min: 0, max: 1 }`, `"0..n"` -> `{ min: 0, max: "many" }`, `"1..n"` -> `{ min: 1, max: "many" }`. Until `OD-3` resolves, `{ source, target, status }` fails under `engram.metamodel/v1` with `MM_REL_INVALID_CARDINALITY`.

**Cardinality counts (verified against both partner drafts):** `60` cardinalities across the two partner drafts and their bridge drafts — `ui@1`: `30` in-profile relation cardinalities + `3` in its `ui-bridge@1` draft; presentation draft: `22` in-profile + `5` in its `x_presentation.bridges` — of which `5` are `provisional` (`3` in `ui@1`, `2` in the presentation draft). The presentation draft uses the **same** `{ source, target, status }` cardinality writing as `ui@1`.

### 4.5 `no_cross_emission` Enforcement

Generalized from `ui@1` (`profiles/ui/v1/profile.yaml:1270-1272,1950-1953`):
1. **Declaration layer:** Zero `:` in local `node_types` keys (`src/metamodel/composition.ts:84-105`). Third-party lineages accept **no** `file_projections` (`track-pr-slice` and `h2a-harness-overlay` refuse with `MM_FILE_SHAPE_LINEAGE_FORBIDDEN`; unknown kinds also refuse). Extensions (`x_*`) never waive `no_cross_emission`.
2. **Bridge layer:** Foreign endpoint types appear solely via `composed_lineage_pins` or a `profileRole: "bridge"` profile. A `ui@1` producer never mints `app-context@1` nodes, and `app-context@1` never mints `ui@1` nodes.
3. **Extraction layer:** the `node_type`-membership half reuses `validateProfileExtraction` (`src/profile-validate.ts:691`), which refuses any node whose `node_type` is absent from the single profile's closed `node_types` (`unknown_node_type`, `src/profile-validate.ts:466-476`). The explicit-`lineage` half is **new code** in `cross-emission.ts` (lot `TP-4`): no existing check in `src/profile-validate.ts` inspects a `lineage` field on nodes, and the new refusal registers diagnostic code `MM_TP_CROSS_EMISSION_FORBIDDEN` accordingly. Shared-vocabulary rules within a lineage (e.g., `ui@1` `Package`/`Icon`) never cross lineage boundaries.

### 4.6 `composed_lineage_pins` Rules

1. Target `lineage` accepts `AnyLineageId`; version must be exact SemVer (`MM_COMPOSE_FLOATING_VERSION`), digest `Sha256Digest` (`MM_COMPOSE_INVALID_DIGEST`), registered (`MM_COMPOSE_TARGET_NOT_REGISTERED`), and byte-equal (`MM_COMPOSE_DIGEST_MISMATCH`). The lineage check widens to `AnyLineageId` in exactly three functions: `validateSingleCompositionPin` (`src/metamodel/validate-composition.ts:32,69`), `validateComposedLineagePins` (`:183`), and `validateCrossLineageComposition` (`src/metamodel/composition.ts:234`, which delegates to `validateComposedLineagePins` at `:246`). Every other call site that gates on `VALID_LINEAGES` (identity gate `validate-syntax.ts:154-174`, auth gate `validate-auth.ts:131-217`, session adapter `session-extraction-adapter.ts:400,411`, verdict ledger `verdict-ledger.ts:430-433`) stays closed to the four built-in lineages; a closed site presented with an `ext.*` pin refuses with its existing code (e.g. `MM_IDENTITY_MISSING_REQUIRED`, `MM_COMPOSE_TARGET_NOT_REGISTERED`), and the refusal code for non-`ext.` unknown lineages at the widened sites is unchanged (`MM_COMPOSE_TARGET_NOT_REGISTERED`).
2. Target lifecycle: `published`/locked `archi@1` pass; `deprecated`/`superseded` emit warning `MM_TP_PIN_TARGET_DEPRECATED`; `retired`/`suspended`/`revoked` refuse (`MM_TP_PIN_TARGET_REVOKED`).
3. **Core dependency-inversion guard:** Built-in domain profiles (`archi`, `engram`, `track`, `h2a` with `profileRole: "domain"`) MUST NOT pin any `ext.*` lineage (`MM_TP_CORE_DEPENDENCY_INVERSION`). Cross-lineage links belong in bridge profiles.
4. Acyclic DAG check runs over the unified graph (`MAX_REACHED_TARGETS = 1024`, `src/metamodel/composition.ts:134`).
5. Read-only bindings only: `extends`, `inherits`, `override_node_types`, `external_overrides` refuse (`src/metamodel/composition.ts:12`).

### 4.7 Bridge Profiles

1. `profile_role: "bridge"` exempts the profile from **both** empty-`node_types` checks — the plain string error at `src/ontology-profile.ts:384-386` and the `MM_NODE_EMPTY_SET` code emitted at `src/metamodel/validate-nodes.ts:390` and `src/metamodel/semver-gate.ts:538` — and enforces: `node_types: {}` (`MM_TP_BRIDGE_DECLARES_NODE_TYPES`), `>= 2` distinct pinned lineages (`MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES`), non-empty `relation_types` with external `<importAlias>:<TypeId>` endpoints only, and zero `registries`/`file_projections`/`domain_policies`.
2. Bridges connecting a built-in lineage to a third-party lineage live in `lineage: "engram"` (matching `ui-bridge@1` at `profiles/ui/v1/profile.yaml:1878-1883`). Transitioning to `published` requires `CoReviewSignoff` from every distinct pinned lineage owner (`MM_TP_BRIDGE_COREVIEW_MISSING`).
3. Relations require `requires_evidence: true` and explicit `assertion_basis` (e.g., full locator equality, never name/slug matching, `profile.yaml:1915-1925`).
4. **OPEN — bridges between two third-party lineages (`ext.* <-> ext.*`) and bridges touching a `private:<tenant>` lineage:** ownership, authoring lineage, and visibility of such bridges are explicitly **open** design points (pending the owner's fifth question on private partners; see §13). The domain names `bridge` / `bridges` are **reserved** (§1.3 item 3), so partner-authored bridge lineages must use a non-reserved `<domain>`.

### 4.8 G0 `EXT` Family Alignment

- Every third-party row carries explicit `family: "EXT"`, mandatory `licenceClosure` (`⊆ {MIT, Apache-2.0, CC0} ∩ charter.licenceAllowlist`, `MM_TP_LICENCE_NOT_ALLOWED`), mandatory `coverage` (`MM_TP_COVERAGE_MISSING`), and a `family-corpus` receipt (`validatorRole: "retained-check"`, `verdict: "pass"`, `resultEvidence.evidenceState === "resolved"`).
- In v1, `ruleSheets: []` with `severityPolicyDigest: null` (`src/ontology-guardian/admission.ts:697,804-806`), deferring a dedicated `EXT` severity vocabulary in `effectiveSeverityOf` (`:402-411`).
- `private:<tenant>` entries expose no body or business names and return deny-as-missing to other tenants.

---

## 5. Versioning, Lifecycle, and Retirement

### 5.1 SemVer Progression

Reusing `validateVersionProgression` (`src/metamodel/validate-versioning.ts:616-677`):
- Published releases require exact `MAJOR.MINOR.PATCH` (no `"1"`, no prerelease).
- Identical `(lineage, templateId, version)` with equal `templateDigestSha256` and `presentationDigest` is idempotent (`idempotent: true`); divergent digest refuses (`MM_VERSION_IMMUTABLE_CONFLICT`).
- `PATCH` = presentation/docs only; `MINOR` = additive/widening (`MM_VERSION_MINOR_REQUIRED_FOR_ADDITIVE` otherwise); `MAJOR` = breaking (`MM_VERSION_MAJOR_REQUIRED_FOR_BREAKING` otherwise) with mandatory `MappingFile` on renames (`MM_VERSION_UNMAPPED_BREAKING_RENAME`).
- Non-initial versions require `parent_pin` in the same stream (`MM_VERSION_PARENT_PIN_MISSING_OR_MISMATCH`) with strictly higher SemVer (`MM_VERSION_REGRESSION`). Offline forks follow Spec 0 §5.3.

### 5.2 Lifecycle States

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published : EXT receipts + co-review
  published --> deprecated : reason + deprecatedAt
  published --> superseded : successor + migrationRef
  deprecated --> superseded : successor + migrationRef
  deprecated --> retired
  superseded --> retired
  published --> suspended : hold
  suspended --> published : cleared
  draft --> revoked
  published --> revoked
  suspended --> revoked
  deprecated --> revoked
  superseded --> revoked
  retired --> [*]
  revoked --> [*]
```

| State | New Instances | New Composed Pins | Historical Reads |
| :--- | :---: | :---: | :---: |
| `draft` | No | Draft bridges only | Yes (`draft`) |
| `published` | Yes | Yes | Yes |
| `deprecated` | Warning | Warning | Yes |
| `superseded` | Warning | Warning | Yes |
| `retired` | No (`MM_TP_VERSION_RETIRED`) | No (`MM_TP_PIN_TARGET_REVOKED`) | Yes (forever) |
| `suspended` | No | No | Yes (`suspended`) |
| `revoked` | No | No (`MM_TP_PIN_TARGET_REVOKED`) | Yes (`revoked`, audit) |

Publisher-initiated transitions require the lineage mandate; governance may suspend/revoke for key compromise, licence contamination, or D7 privacy breaches. Rows are **never deleted** silently.

---

## 6. Catalogue Queries Across Lineages

Read-only, zero-load, re-validated on read (`hydrate`), no implicit `"latest"`, ordered deterministically by `(lineage, templateId, semver(templateVersion))` (matching `byKey`, `src/lineage-registry/store.ts:1436`), bounded `limit` `1..200` (default `50`), opaque cursor bound to filter SHA-256 (`MM_TP_CATALOG_CURSOR_INVALID`), and deny-as-missing `"not-found"` for unauthorized `private:<tenant>` viewers (`src/ontology-guardian/companion-publication.ts:531-538`).

```ts
// status: proposed
export interface CatalogViewerContext { readonly viewerTenant?: string; }
export interface LineageSummary {
  readonly lineage: AnyLineageId;
  readonly kind: "builtin" | "delegated" | "third-party";
  readonly owner: string;
  readonly family: AdmissionFamily;
  readonly charterStatus?: PublisherCharterStatus;
  readonly templateCount: number; // Visible to viewer only
}
export interface CrossLineageCatalogQueryPort {
  listLineages(filter?: { includeBuiltin?: boolean; includeThirdParty?: boolean; publisherId?: string; family?: AdmissionFamily; cursor?: string; limit?: number }, viewer?: CatalogViewerContext): Promise<CatalogListResult<LineageSummary>>;
  listTemplates(filter?: { lineage?: AnyLineageId; templateId?: string; publisherId?: string; profileRole?: "domain" | "bridge"; lifecycles?: readonly TemplateLifecycleState[]; includeRetired?: boolean; includeRevoked?: boolean; cursor?: string; limit?: number }, viewer?: CatalogViewerContext): Promise<CatalogListResult<CatalogTemplateSummary>>;
  resolveTemplateVersion(lookup: { lineage: AnyLineageId; templateId: string; templateVersion: string; templateDigestSha256?: Sha256Digest }, viewer?: CatalogViewerContext): Promise<ResolveTemplateResult>;
  listBridgesFor(target: { lineage: AnyLineageId; templateId?: string; templateVersion?: string }, viewer?: CatalogViewerContext): Promise<CatalogListResult<CatalogTemplateSummary>>;
  getDependencyGraph(query: { lineage: AnyLineageId; templateId: string; templateVersion: string; direction: "imports" | "dependents" | "both"; maxDepth?: number }, viewer?: CatalogViewerContext): Promise<DependencyGraphResult>;
}
```

**Scope separation:** Catalogue queries answer metadata/pin/bridge/impact questions from the registry. Instance graph queries (e.g., "which views compose component X", `engram_catalog_for_target`) run solely over commit-pinned ingested fragments — never over the lineage registry.

---

## 7. Boundary: What Stays Out of `engram`

| Artifact | Authoritative Home | Rule |
| :--- | :--- | :--- |
| Partner profile source (e.g., `ui@1` `profile.yaml`) | Partner repo | Never copied into `engram/profiles/` as editable source |
| Partner extractors / skills (e.g., `index-ui`) | Partner repo | Zero partner code in `engram` |
| Partner conformance corpora | Partner repo | Only `corpusDigest` + `family-corpus` receipt enter `engram` |
| **Ontology instances / fragments** (e.g., `generated/ui@1/<producerId>/...`) | Producer / app repos | Stay in their repositories; never stored in `engram` lineage registry or `registry/entries.v1.json` (`README.md:4-5`) |
| Partner runtime code, renderers, MCP servers, design tokens | Partner repo | Zero-load invariant (`FX-CAT-PUB`) |
| Partner signing private keys & credentials | Partner KMS / CI | Only public Ed25519 SPKI PEM keys enter `trustRoot` |
| Metamodel validator, charter store, `engram`-authored bridges, receipts, query port | `engram` Git repo | Core governance and integrity surface |
| **Pinned rows** (registered lineage/template rows, digests, `pinnedRawBytes`, `pinnedBundleJson`) | **Registry storage** behind `LineageRegistryStoragePort` (`src/lineage-registry/ports.ts:189`; today only the in-memory adapter exists, `createInMemoryLineageRegistryStorage`, `src/lineage-registry/store.ts:1694`) | Pinned rows go to **registry storage**, never to the engram Git repository |

---

## 8. Migration With Zero Change for the Four Existing Lineages

Guarantees for `archi`, `h2a`, `track`, and `engram`:
1. `LineageId` (`src/metamodel-contracts.ts:5`) and `VALID_LINEAGES` (`src/metamodel/validate-common.ts:57`) stay unchanged.
2. `ARCHI_V1_BOOTSTRAP_RECORD` (`src/lineage-registry/store.ts:1296`), `ARCHI_V1_BOOTSTRAP_KEY` (`ports.ts:22-26`), `LINEAGE_SOLE_AUTHOR_PROVIDER` (`:29-34`), `LINEAGE_REGISTRATION_RIGHTS` (`:37-40`), and `registry/entries.v1.json` stay byte-identical.
3. Existing 21-column `LineageRegistryStoredRow` rows (`store.ts:559`) are never rewritten (missing `registrySchemaVersion` defaults to `1`).
4. Existing `40` `METAMODEL_DIAGNOSTIC_CODES` (`src/metamodel/diagnostics.ts:7-48`) stay unchanged.
5. `createLineageRegistryStore(options)` without `options.thirdParty` preserves the exact closed 4-lineage behavior.
6. Zero edits to `src/lineage-registry/verdict-ledger.ts`, `src/lineage-registry/projection.ts`, `src/session-extraction-adapter.ts` (Phase 1), and `src/h2a-lineage/contracts.ts`. Existing tests (`tests/lineage-registry.test.ts`, `tests/metamodel-*.test.ts`, `tests/h2a-lineage-*.test.ts`, `tests/ontology-guardian-g0*.test.ts`) pass unmodified.

---

## 9. Diagnostics Catalogue

All `40` existing `METAMODEL_DIAGNOSTIC_CODES` (`src/metamodel/diagnostics.ts:7-48`) are reused verbatim where applicable. Third-party extension codes (`THIRD_PARTY_DIAGNOSTIC_CODES`):

| Code | Sev | Path | Trigger |
| :--- | :---: | :--- | :--- |
| `MM_TP_LINEAGE_INVALID_SYNTAX` | `error` | `lineage` | Fails `THIRD_PARTY_LINEAGE_RE` or NFC check |
| `MM_TP_LINEAGE_RESERVED_NAME` | `error` | `lineage` | Reserved/confusable `<publisher>` or `<domain>` (§1.3) |
| `MM_TP_LINEAGE_COLLISION_BUILTIN` | `error` | `lineage` | Targets `archi`, `h2a`, `track`, or `engram` |
| `MM_TP_PUBLISHER_NOT_CHARTERED` | `error` | `lineage` | No charter exists for lineage |
| `MM_TP_PUBLISHER_SUSPENDED` | `error` | `auth.charter` | Charter is `suspended` |
| `MM_TP_PUBLISHER_REVOKED` | `error` | `auth.charter` | Charter is `revoked` or `retired` |
| `MM_TP_PUBLISHER_SCOPE_VIOLATION` | `error` | `auth.writerMandate.rights` | Wildcard right, unchartered lineage, or instance/key mismatch |
| `MM_TP_PROVENANCE_REPO_MISMATCH` | `error` | `provenance.sourceRepo` | Repo not in `charter.allowedSourceRepos` |
| `MM_TP_PROVENANCE_COMMIT_NOT_PINNED` | `error` | `provenance.sourceRevision` | Not a 40-lowercase-hex Git commit SHA |
| `MM_TP_TAG_MISMATCH` | `error` | `metamodel_version` | Digest replays alternate `v1`/`0.1.0` tag |
| `MM_TP_CROSS_EMISSION_FORBIDDEN` | `error` | `node_types` / `nodes[i]` | Profile or extraction emits foreign-lineage node type |
| `MM_TP_PIN_TARGET_REVOKED` | `error` | `composed_lineage_pins[i]` | Target is `retired`, `suspended`, or `revoked` |
| `MM_TP_PIN_TARGET_DEPRECATED` | `warning` | `composed_lineage_pins[i]` | Target is `deprecated` or `superseded` |
| `MM_TP_CORE_DEPENDENCY_INVERSION` | `error` | `composed_lineage_pins[i]` | Built-in domain lineage pins `ext.*` |
| `MM_TP_IMPORT_ALIAS_SHADOW` | `error` | `composed_lineage_pins[i].importAlias` | `importAlias` shadows built-in lineage targeting another lineage |
| `MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES` | `error` | `composed_lineage_pins` | Bridge pins `< 2` distinct lineages |
| `MM_TP_BRIDGE_DECLARES_NODE_TYPES` | `error` | `node_types` | Bridge declares non-empty `node_types` |
| `MM_TP_BRIDGE_COREVIEW_MISSING` | `error` | `coReviewSignoffs` | Cross-owner `published` bridge missing owner signoff |
| `MM_TP_LICENCE_NOT_ALLOWED` | `error` | `provenance.licenceClosure` | Missing or disallowed licence (outside `{MIT, Apache-2.0, CC0}` ∩ charter) |
| `MM_TP_COVERAGE_MISSING` | `error` | `provenance.coverage` | Missing `declaredLimits` or invalid `coverageDigest` |
| `MM_TP_VERSION_RETIRED` | `error` | `version` | Targets `retired`, `suspended`, or `revoked` version |
| `MM_TP_CATALOG_CURSOR_INVALID` | `error` | `filter.cursor` | Malformed cursor or filter-digest mismatch |
| `MM_TP_CATALOG_LIMIT_EXCEEDED` | `error` | `filter.limit` | `limit` outside `1..200` |

G0 `checkAdmission` keeps returning `{ admitted: false, code: "missing-receipt", reason }` (`src/ontology-guardian/admission.ts:107-109,225-227`); unauthorized private-tenant reads return `"not-found"`.

---

## 10. Threat Model

**Assets:** built-in lineage exclusivity; third-party record integrity/attribution; zero-load runtime safety; private-tenant/D7 confidentiality; accurate bridge/dependency graphs.  
**Trust boundary:** Partner repo → partner CI (untrusted) → Ed25519 signing authority → pure `engram` gate → untrusted storage port (re-verified on every read) → catalogue readers.

| ID | Threat | Vector | Mitigation | Residual Risk |
| :---: | :--- | :--- | :--- | :--- |
| **T1** | **Spoofed publisher** | Forged `publisher.packageName`, wrong `callerProvider`, cross-instance or revoked key | Exact charter `callerProvider` + `actorInstance` + `trustedKeyIds` ∩ non-revoked `trustRoot` + Ed25519 RFC 8785 + non-wildcard right (§2.3) | Key compromise before revocation propagates |
| **T2** | **Hash / digest mismatch** | Swapping `rawSha256`/`profileHash`, branch/tag commit, duplicate YAML keys, `v1`/`0.1.0` replay, forged `entryDigest` | Distinct recomputed pins (§3.1); 40-hex commit; duplicate-key check (`ontology-profile.ts:309`); `verifyMetamodelDigest`; external `entryDigest` | Upstream force-push (mitigated by `OD-4` Option A) |
| **T3** | **Namespace shadowing** | `archi`, `engram-ui`, `ext.arch1.*`, Cyrillic homoglyphs, `importAlias: archi` | Mandatory `ext.` prefix; lowercase ASCII + NFC; reserved/confusable blocklist (§1.3); `MM_TP_IMPORT_ALIAS_SHADOW` | Similar non-reserved ASCII handles need PR review |
| **T4** | **Cross-emission bypass** | Foreign `node_type`, colon IDs, `track-pr-slice` in `ext.*` | Declaration, projection, and extraction `no_cross_emission` checks (§4.5) | Semantic duplication under new names needs co-review |
| **T5** | **Code execution** | `linking.normalize.fn`, `__proto__`, ReDoS regex, YAML bombs, dynamic `import()` | Zero-load (`FX-CAT-PUB`); `findYamlProtoPaths`/`findJsonProtoPaths` (`validate-syntax.ts:20,41`); AST regex check (`validate-common.ts:794`) for profile-authored patterns — `THIRD_PARTY_LINEAGE_RE` is a fixed constant outside that scope by construction (§1.2) | Parser/runtime vulnerabilities in Node/`yaml` |
| **T6** | **Dependency poisoning** | Cycles, core pinning `ext.*`, pinning revoked target, bridge overriding endpoints | `MM_COMPOSE_CYCLE_DETECTED`, `MM_TP_CORE_DEPENDENCY_INVERSION`, `MM_TP_PIN_TARGET_REVOKED`, bridge `node_types: {}` + co-review | Deprecation churn for bridge owners |
| **T7** | **Replay / rollback / fork** | Expired mandate, same-version rewrite, omitted `parent_pin`, offline split-brain | Injected `clock.now()`; `MM_VERSION_IMMUTABLE_CONFLICT`; `parent_pin` + `MM_VERSION_REGRESSION`; Spec 0 §5.3 | Misconfigured host clock |
| **T8** | **Licence / PII leak** | Copyleft dep, sensitive strings in public profile, private-tenant probing | `{MIT, Apache-2.0, CC0}` allowlist; D7 `validatePrivacyDenylist` (`validate-privacy.ts:74`); deny-as-missing `"not-found"` | Unlisted sensitive terms need PR review |
| **T9** | **Storage tampering** | Swapped key row, altered `pinnedRawBytes`, dropped `archi@1` | `admitRow` key binding + full `hydrate` recompute (`store.ts:1081,1338`) | Private ref-only rows depend on owner receipts |
| **T10** | **Resource DoS** | `> 8 MiB` file, `> 256` depth, `> 1024` composed targets, huge listing | `MAX_BYTES`/`MAX_SIZE`/`MAX_DEPTH`/`MAX_TEXT` (`store.ts:126-132`); `MAX_REACHED_TARGETS=1024` (`composition.ts:134`); `limit <= 200` | Request volume needs host rate limiting |

Additional residuals: truncated 32-hex node IDs (`uiNodeId`, `src/node-id.ts:28-39`) carry negligible birthday collision risk; `engram` verifies contract conformance, not domain modelling soundness.

---

## 11. Owner Decision Questions

### 11.0 Owner decisions (2026-12-21)

The owner answered through native questions after reading the decision dossier. Every answer chose the recommended option.

| Question | Owner answer (verbatim) | Effect on this specification |
| --- | --- | --- |
| `OD-1` namespace | « Préfixe « ext. » + éditeur (Recommandé) » | Option A is normative: `ext.<publisher>.<domain>`. |
| `OD-2` charter | « Fichier relu dans le dépôt engram (Recommandé) » | Option A for v1: Git-reviewed static charter, behind `PublisherCharterStorePort`. |
| `OD-3` cardinality | « Format engram, partenaires convertissent (Recommandé) » | Option A: `{ in, out }` unchanged; partners map their notation. |
| `OD-4` storage | « Copie exacte publics, référence privés (Recommandé) » | Option A: verbatim bytes for public profiles, reference-only allowed for `private:<tenant>`. |
| Private partners (dossier question 5) | « Charte hors dépôt, config privée (Recommandé) » | A private charter is never committed to the public repository; it is read from the installation private configuration through the same port. |
| Design-system diagram-representation ontology | « Ontologie partenaire du DS (Recommandé) » | It is a third-party lineage published by the design system (`ext.sentropic-ds.<domain>`), validated by engram and referenced by the ontology catalogue; it is not part of the engram catalogue package. |

Item `U7` (§12) is resolved by this table.

### `OD-1` — Third-Party Lineage Namespace Format
- **Options:** **(A)** Mandatory `ext.<publisher>.<domain>` prefix (e.g., `ext.sentropic-ds.ui`) — collision-proof forever, matches G0 `EXT`; `ui@1` updates `lineage` on its `engram.metamodel/v1` migration. **(B)** Unprefixed `<publisher>` with blocklist (e.g., `sentropic-ds`) — matches draft, ongoing collision/denylist burden. **(C)** Reverse-DNS (`ca.sent-tech.ui`) — longer keys, coupled to DNS ownership, diverges from `EXT`.
- **Recommendation:** **Option A** — structural collision immunity with minimal one-time migration cost.

### `OD-2` — Publisher Charter Onboarding & Trust Root
- **Options:** **(A)** Git-reviewed static charter file in `engram` + `H2AMandateTrustRootPort` — auditable, offline, zero new infra; PR per new partner/key rotation (zero PR per template version). **(B)** `h2a`-delegated dynamic signed charters over `cluster-mesh` — zero PR per partner, depends on unbuilt federation/revocation transport. **(C)** Open self-service TOFU — unacceptable squatting/licence risk.
- **Recommendation:** **Option A for v1**, behind `PublisherCharterStorePort` so Option B can follow once `cluster-mesh` federation lands.

### `OD-3` — Harmonizing Relation `cardinality` With `ui@1`
- **Options:** **(A)** Keep `engram.metamodel/v1` `{ in, out }` unchanged; `ui@1` maps `source -> in`, `target -> out`, keeping `status` in `x_ui` — zero format churn. **(B)** Additive optional `status?: "declared" | "provisional"` alongside `{ in, out }` (skip runtime check when `provisional`) — small additive change, preserves provisional semantics natively. **(C)** Accept both shapes indefinitely — permanent ambiguity and reversed-direction bug risk.
- **Recommendation:** **Option A** if `engram.metamodel/v1` stays frozen, or **Option B** if native `provisional` handling is desired. Reject **Option C**.

### `OD-4` — Raw Profile Byte Storage vs Reference-Only Pinning
- **Options:** **(A)** Store verbatim `pinnedRawBytes` (`<= 8 MiB`) for public profiles; allow `null` (ref-only) for `private:<tenant>` — preserves offline `hydrate`, defends against force-push, matches `LineageRegistryStoredRow` (`ports.ts:162`), never stores instances. **(B)** Always reference-only — breaks offline re-verification. **(C)** Reference-only plus optional mirror cache — split source of truth for KB-sized files.
- **Recommendation:** **Option A**.

---

## 12. Test-First Lot Plan

**Rules:** Node.js / TypeScript / Vitest only; **zero Python**; **every new production `.ts` file `<= 150` counted lines** (non-blank, non-comment SLOC). Modifications to existing files that already exceed 150 counted lines (e.g. `src/ontology-profile.ts` at 766 lines) are permitted only as net-neutral or net-negative line deltas with the delta stated per lot; such files are never expanded. New logic lives under `src/lineage-registry/third-party/`; oversized existing files (`store.ts` `1804`, `semver-gate.ts` `1802`, `profile-bundle.ts` `1641`) are not expanded. Tests are written first and observed red before implementation. **Scope note:** this lot lifts only the **first** of the two `ui@1` registration-hold conditions (the third-party contract); the second (cluster-mesh discovery, U6) remains out of scope.

| Lot | Scope | First-Written Tests (`tests/third-party-lineage/`) | Prod Files (Est. Counted Lines) | Deps | Exit Command |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **`TP-0`** | Contracts & diagnostics | `contracts.test.ts`: `LineageId` unchanged; `THIRD_PARTY_DIAGNOSTIC_CODES` disjoint & unique | `contracts.ts` (`~110`, includes the `BuiltinLineageId` / `ThirdPartyLineageId` / `AnyLineageId` aliases of §1.1), `diagnostics.ts` (`~75`) | `OD-1` | `npx vitest run tests/third-party-lineage/contracts.test.ts && npm run lint` |
| **`TP-1`** | Identity & reserved names | `identity.test.ts`: valid `ext.*`; built-in collisions, homoglyphs, non-NFC, reserved tokens, `importAlias` shadow; length bounds via `THIRD_PARTY_PUBLISHER_MAX_LENGTH` / `THIRD_PARTY_LINEAGE_MAX_LENGTH` | `identity.ts` (`~120`) | `TP-0` | `npx vitest run tests/third-party-lineage/identity.test.ts && npm run lint` |
| **`TP-2`** | Charter, provenance & auth | `charter-auth.test.ts`: active/suspended/revoked, wildcards, key/instance mismatch, repo mismatch, non-40-hex commit, wall-clock guard | `charter.ts` (`~125`), `auth.ts` (`~130`) | `TP-1`, `OD-2` | `npx vitest run tests/third-party-lineage/charter-auth.test.ts && npm run lint` |
| **`TP-3`** | `v1`/`0.1.0` tag + bridges | `metamodel-bridge.test.ts`: `0.1.0` parity, cross-tag replay, bridge `node_types: {}` & `>=2` pins, co-review, `{source,target,status}` refused | `src/metamodel/metamodel-version-tag.ts` (`~15`, new), `src/ontology-profile.ts` (net `+1`: 8 call-site substitutions + 1 import), `bridge.ts` (`~120`) | `TP-0`, `OD-3` | `npx vitest run tests/third-party-lineage/metamodel-bridge.test.ts tests/metamodel-v1-validator.test.ts && npm run lint` |
| **`TP-4`** | `no_cross_emission` & pins | `composition.test.ts`: `ext.* -> engram` OK; core `-> ext.*` refused; cycles; revoked target; colon key; foreign extraction node | `composition.ts` (`~135`), `cross-emission.ts` (`~100`) | `TP-1`, `TP-3` | `npx vitest run tests/third-party-lineage/composition.test.ts tests/metamodel-versioning-and-composition.test.ts && npm run lint` |
| **`TP-5`** | G0 `EXT`, licences & zero-load | `admission.test.ts`: `EXT` `family-corpus` pass; GPL/missing licence/coverage/unresolved refused; `linking.normalize.fn` refused; 0 dynamic imports; D7 hit | `admit.ts` (`~140`) | `TP-2`, `TP-4`, `OD-4` | `npx vitest run tests/third-party-lineage/admission.test.ts tests/ontology-guardian-g0-admission.test.ts && npm run lint` |
| **`TP-6`** | V2 row, `hydrate`, lifecycle | `store-lifecycle.test.ts`: idempotency, conflict, tampered bytes/row swap, full lifecycle, revoked pins, 4 built-ins untouched | `row.ts` (`~130`), `store.ts` (`~145`), `lifecycle.ts` (`~110`) | `TP-5` | `npx vitest run tests/third-party-lineage/store-lifecycle.test.ts tests/lineage-registry.test.ts && npm run lint` |
| **`TP-7`** | Cross-lineage catalog queries | `catalog-query.test.ts`: deterministic sort, filter-bound cursor, `limit<=200`, `listBridgesFor`, dependency graph, private deny-as-missing | `query.ts` (`~140`) | `TP-6` | `npx vitest run tests/third-party-lineage/catalog-query.test.ts && npm run lint` |
| **`TP-8`** | Synthetic E2E + line-cap check | `e2e-synthetic.test.ts`: synthetic `ext.sentropic-ds.ui@1.0.0` (20 types, `{in,out}`), synthetic `ui-bridge@1`, `1.1.0`/`2.0.0` + `MappingFile`, Node SLOC `<= 150` check, zero regression | `index.ts` (`~35`), synthetic fixtures in `tests/fixtures/third-party/` | `TP-7` | `npx vitest run tests/third-party-lineage/ tests/lineage-registry.test.ts tests/h2a-lineage-registration.test.ts tests/ontology-guardian-g0*.test.ts && npm run lint` |

---

## 13. Appendix — Unverified Claims Index

| # | Claim | Status | Verification Required |
| :---: | :--- | :---: | :--- |
| **U1** | Repo URL, schema, publisher handle, and version of **Sentropic ecosystem ontology** | `unverified` | Inspect partner repo and charter it |
| **U2** | Canonical repo URL, repository visibility, and charterability of the **presentation / communication-support profile** draft (draft exists in another repository: `16` node types, `22` relation types; publisher label `sentropic-pres` **provisional**; local path deliberately not cited) | `unverified` | Confirm repository visibility and canonical URL before charting/pinning |
| **U3** | Canonical remote Git URL of `sent-tech-design-system` | `unverified` | Confirm for `charter.allowedSourceRepos` |
| **U4** | Post-amendment `engram.metamodel/v1` digests for `ui@1` | `unverified` | Re-measure after `OD-3` + SemVer `1.0.0` migration |
| **U5** | `ui@1` `closureDigest`, `coverageDigest`, and `family-corpus` receipt | `unverified` | Generate in partner CI after `TP-5` |
| **U6** | `cluster-mesh` federated discovery & dynamic charter revocation — the **second** of the two `ui@1` registration-hold conditions; this lot lifts only the first (third-party contract), this one remains | `unverified` | Separate repo; out of scope for v1 |
| **U7** | Owner resolution of `OD-1`–`OD-4` | `unverified` | Decide before `TP-0` |
| **U8** | Whether `sent-tech-design-system` `feat/site-marketing-primitives-r5` (`fbabb4ff...`) merged `packages/ui-ontology` to default branch | `unverified` | Confirm merge SHA before registering `ui@1` — **resolved factually**: `ui-ontology` is on `origin/main` at commit `080d72fc8`, profile byte-identical (§0.2 item 2) |
| **U9** | **OPEN** — reference-only mode leaves `pinnedBundleJson` and `nodeTypeIds` non-null (§3.2, `pinnedRawBytes: Uint8Array \| null` vs `pinnedBundleJson: string` and `nodeTypeIds: readonly string[]`) | `open` | Design point pending owner question 4 (`OD-4`): should ref-only rows also null out `pinnedBundleJson`/`nodeTypeIds`? |
| **U10** | **OPEN** — the licence mandate on `private:<tenant>` entries (charter `licenceAllowlist` §2.2; `ThirdPartyProvenance.licenceClosure` §2.4; G0 `EXT` gate §4.1 stage 10 and §4.8; `MM_TP_LICENCE_NOT_ALLOWED` §9; lot `TP-5` §12; G0 §5.3; `src/ontology-guardian/companion-publication.ts:107-108,275-277`) | `open` | Whether the `{MIT, Apache-2.0, CC0}` licence mandate applies to `private:<tenant>` entries is pending the owner's fifth question on private partners |

---

## Revision log (review minors, round 1)

Review: `.tmp/REVIEW-lineage-3p.md` — verdict APPROVE WITH MINORS, eight findings all MINOR. Conductor ruling: every MINOR applied as proposed, each verified against the working-tree code at the cited `file:line` before editing. Architecture, the four owner decision questions (§11), and the zero-change guarantee (§8) are unchanged.

| # | Finding | Verification (file:line) | Resolution |
| :---: | :--- | :--- | :--- |
| 1 | §4.6 did not state which call sites widen to `AnyLineageId` and which stay closed, nor the diagnostic a closed site emits | `VALID_LINEAGES.has(pinLineage)` refusal at `src/metamodel/validate-composition.ts:69-72` inside `validateSingleCompositionPin` (`:32`); `validateComposedLineagePins` at `:183`; `validateCrossLineageComposition` at `src/metamodel/composition.ts:234` delegating at `:246` | §4.6 rule 1 now names the three widened functions and states that all other `VALID_LINEAGES` gates stay closed, emitting their existing codes; refusal code for non-`ext.` unknown lineages unchanged (`MM_COMPOSE_TARGET_NOT_REGISTERED`) |
| 2 | Two distinct empty-`node_types` checks; bridge carve-out must exempt both | Plain string error `src/ontology-profile.ts:384-386`; `MM_NODE_EMPTY_SET` emitted at `src/metamodel/validate-nodes.ts:390` and `src/metamodel/semver-gate.ts:538`; code defined `src/metamodel/diagnostics.ts:23` | §0.3 item 2 and §4.7 item 1 now name all three sites as requiring the bridge exemption |
| 3 | §4.5 item 3 attributed a `lineage`-disagreement refusal to `validateProfileExtraction`, which never inspects `lineage` | `validateProfileExtraction` at `src/profile-validate.ts:691`; real check is `node_type` membership (`unknown_node_type`, `:466-476`); no `lineage` field check exists in `src/profile-validate.ts` | §4.5 item 3 reworded: `node_type`-membership half reuses `validateProfileExtraction`; explicit-`lineage` half is new code in `cross-emission.ts` (lot `TP-4`) registering `MM_TP_CROSS_EMISSION_FORBIDDEN` |
| 4 | §4.1 stage 4 cited line 309 as `parseOntologyProfile`; it is `findDuplicateKey` | `findDuplicateKey` at `src/ontology-profile.ts:309-313`; `parseOntologyProfile` at `:314`; `validateOntologyProfile` at `:329`; `hashOntologyPresentation` at `:656` | §4.1 stage 4 now cites `:309-313` for the duplicate-key check and `:314` for `parseOntologyProfile` separately |
| 5 | Spec did not state whether `THIRD_PARTY_LINEAGE_RE` is submitted to the ReDoS AST guard | `validateRegexPattern` at `src/metamodel/validate-common.ts:794` applies to profile-authored patterns; the proposed regex is linear (no nested quantifiers) | §1.2 and threat T5 (§10) now state the regex is a fixed constant, not partner-supplied, hence outside `validateRegexPattern`'s scope by construction, with negligible ReDoS risk stated explicitly |
| 6 | `bundleDigest` citations imprecise; §4.1 stage 5 cited `:599` (the `bundleProfile` export line) | `computeBundleDigest` definition at `src/profile-bundle.ts:186`, call site at `:564`; `bundleProfile` export at `:599` | §3.1 and §4.1 stage 5 now cite `:186` (definition) and `:564` (call) consistently |
| 7 | §12 150-line cap vs `TP-3` modifying already-oversized `src/ontology-profile.ts` (766 lines) with an impossible `+6/-8` budget | Eight strict `=== "engram.metamodel/v1"` checks confirmed at `src/ontology-profile.ts:387,449,578,588,617,675,720,735`; file is 766 lines | §4.3 moves `isMetamodelV1Tag` into a new small module (`src/metamodel/metamodel-version-tag.ts`, `~15` lines) leaving a pure call-site substitution (net `+1`); §12 rules now state the 150-line cap applies to new files and that modifications to oversized files are limited to stated net-neutral/negative deltas; `TP-3` row updated |
| 8 | §4.8 licence intersection redundant with charter `licenceAllowlist` type | G0 `licenceClosure` row at `SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:717` states the three-licence set; charter type (§2.2) restricts `licenceAllowlist` to the same three | §2.2 invariants gain a clarifying sentence: the intersection is always the allowlist itself and never widens it |

---

## Revision log (factual amendments after dossier completion)

Factual amendments applied after the decision dossier was completed, independent of the owner's pending answers. Each was verified against code or read-only partner drafts (file:line) before writing. Architecture, §11 recommendations, and anything depending on the owner's answers are unchanged.

| # | Amendment | Verification (file:line) | Resolution |
| :---: | :--- | :--- | :--- |
| 1 | Presentation profile draft exists in another repository; do not cite its local path (repository visibility unverified); publisher label provisional | Draft inspected read-only: `16` node types, `22` in-profile relation types; publisher label `sentropic-pres` | §0.2 item 3, §1.4 presentation row, and U2 updated: draft exists (`16` node types, `22` relation types); local path deliberately not cited; `sentropic-pres` marked **provisional** |
| 2 | Design-system `ui-ontology` is on the design system's `origin/main`, profile byte-identical to the inspected one | `git show origin/main:packages/ui-ontology/profiles/ui/v1/profile.yaml` at commit `080d72fc8e2526c3bd7d6569899b3a94399ae779`; `sha256` matches the inspected worktree copy and `profile-pin.json` `rawSha256` `689f9b5f...` | §0.2 item 2 now states `ui-ontology` is on `origin/main` (commit `080d72fc8`), byte-identical; U8 annotated resolved |
| 3 | This lot lifts only the **first** of the two `ui@1` registration-hold conditions | `profiles/ui/v1/profile.yaml:1956-1959` ("NO engram catalog registration before the third-party registration contract + cluster-mesh discovery") and `README.md:21-24` | §0.2 item 2 withheld-registration bullet, §0.4 note, U6, and §12 rules note now state: lot lifts only the third-party contract (first condition); cluster-mesh discovery (second) remains |
| 4 | Add a fourth partner case: a private domain ontology from another project | Partner case exists; no identifier, lineage name, or publisher name recorded | §0.2 gains item 4 with no identifier, lineage name, or publisher name |
| 5 | Cardinality counts across both partner drafts and their bridge drafts | `ui@1` profile: `30` in-profile + `3` bridge (`ui-bridge@1` section) cardinalities, `3` provisional; presentation draft: `22` in-profile + `5` bridge (`x_presentation.bridges`) cardinalities, `2` provisional; both use `{ source, target, status }` | §4.4 gains a counts paragraph: `60` cardinalities total, `5` provisional; presentation draft uses the same writing as `ui@1` |
| 6 | Distinguish the engram Git repository from registry storage | `LineageRegistryStoragePort` at `src/lineage-registry/ports.ts:189`; only the in-memory adapter exists (`createInMemoryLineageRegistryStorage`, `src/lineage-registry/store.ts:1694`) | §0.4 gains a storage-boundary note; §7 table row split: pinned rows go to **registry storage**, never to the Git repository |
| 7 | Bridges between two third-party lineages and bridges touching a private lineage are explicitly OPEN; reserve `bridge`/`bridges` domain names | §1.3 item 3 already reserves `bridge`/`bridges` as `<domain>` tokens; §4.7 item 2 covered only built-in↔third-party bridges | §4.7 gains item 4 (OPEN `ext.* <-> ext.*` and private-lineage bridges, pending the owner's fifth question); §1.3 item 3 notes the reservation constrains partner-authored bridge lineages |
| 8 | Citation fix | `pinnedRawBytes` field at `src/lineage-registry/ports.ts:162` (not `:163`) | §11 `OD-4` Option A citation corrected `ports.ts:163` -> `ports.ts:162` |
| 9 | Add OPEN items to §13 unverified/open index | §3.2 row schema: `pinnedRawBytes: Uint8Array \| null` but `pinnedBundleJson: string` and `nodeTypeIds: readonly string[]` non-null; licence mandate sites: §2.2 `licenceAllowlist`, §2.4 `licenceClosure`, §4.1 stage 10, §4.8, §9 `MM_TP_LICENCE_NOT_ALLOWED`, §12 `TP-5`; `src/ontology-guardian/companion-publication.ts:107-108,275-277` (`listOf` non-empty predicate; `licenceClosure` closed schema with `oneOf("MIT", "Apache-2.0", "CC0")`) | §13 gains U9 (OPEN: reference-only mode leaves `pinnedBundleJson`/`nodeTypeIds` non-null, pending owner question 4) and U10 (OPEN: licence mandate on `private:<tenant>` entries, pending the owner's fifth question on private partners) |
