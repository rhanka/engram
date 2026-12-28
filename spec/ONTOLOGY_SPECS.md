# Ontology specs

Committed under owner decision E1 (OWNER-DECISIONS-2026-10-30): committed ontology specs live in engram `spec/`, beside the memory specs. Copies are byte-identical; sha256 values below were recomputed after copying.

## Committed specs

### spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md
- Original: `.engram/scratch/design/ontology-guardian/SPEC-G0-guardian-contracts.md`
- sha256: `e51ccb061531e285621f874017f395df0f2dbff9a951d636ca57156db3b6fe3e`
- Status: frozen
- Decision record: SOLID independent Astra review, final round after author switch (`review-G0-astra-sol2.out`, reviewed sha `31f81e0477a4125c18ad84dede813c71cd221ded48c312d6df105663c354974a`), recorded by the conductor on 2026-10-23; verdict source is `review-G0-astra-sol2.out` (`DOSSIER-ontology-guardian.md:730` is the dossier conductor closure).

### spec/SPEC_ONTOLOGY_OPENERP_FROZEN.md
- Original: `.engram/scratch/design/ontology-guardian/openerp/SPEC-openerp-ontology-FROZEN-4ab37c53.md`
- sha256: `4ab37c5361421a5aabff06cb922dea8a93c3ec453b4e9b458958ecccc8195cf1`
- Status: frozen
- Decision record: binding owner decisions recorded verbatim in the spec (2026-10-24: data model managed by engram, based on SAP and/or Odoo for interop; 2026-10-28: open standards only as normative reference, SAP/Odoo as mapping targets; 2026-10-28: MIT-only, no proprietary or LGPL derivation; vocabulary rule versions plus mappings).

### spec/SPEC_ONTOLOGY_OPENERP_ADDENDUM_1.md
- Original: `.engram/scratch/design/ontology-guardian/openerp/ADDENDUM-1-openerp-register-answers.md`
- sha256: `f8a18e137832104202c1ea24f825062815aa22740d35bf8e468cdb7e9d549c13`
- Status: validated
- Decision record: semantic-owner (OpenERP session) answers to gr-conductor, 2026-10-28; verifies frozen sha `4ab37c53…` and the [ONT]/[RET]/[EXP] pins match, reports no spec defect, and closes register items OQ-OP-10 (application convention), OQ-OP-11 (three pseudo-columns only), OQ-OP-12 (negative). OQ-OP-03 stays `unverified`.

### spec/SPEC_ONTOLOGY_DIAGRAM_VIEW_SCHEMA_V2.md
- Original: `.engram/scratch/design/ontology-guardian/SPEC-diagram-view-schema-v2.md`
- sha256: `522d9eb004d6d57dc5b1859a19bd72ab1cbadee20dd4d5760c63729f771dca0c`
- Status: validated (Sol); owner decisions F1-c, F2-a, F3-a, G1, H1 recorded; implementation in progress
- Decision record: `OWNER-DECISIONS-2026-10-30.md` (dossier `DOSSIER-decision-demandes.html`, sha `024effba4d028eae2d2b78e98c710349e3a250d52f33527dc858df33a614c68c`); independent review `view-schema-v2-spec-review-sol.out` gives VERDICT: SOLID on these exact bytes. Owner summary: F1-c keeps the governed view schema as code-governed outside the catalog with exact pins (no new catalog kind, no contract entry); F2-a puts conversion refusals on a separate view-schema list and reuses `incompatible-attribute-schema` at the profile entry gate, with non-canonical failures reported outside the profile report; F3-a keeps `diagram-view-schema@1` as a retained draft selectable by exact pin (not published then deprecated); G1 runs the view-schema conversion separately before profile migration; H1 derives a missing summary id from its existing map key. The spec itself is unedited.

## Other candidates considered, not copied

- G2 diagram profiles: no standalone SPEC file exists in `ontology-guardian/` (filename search empty; only BRIEFs and `DESIGN-NOTE-G2-profiles-round3.md`). Review verdicts are NOT SOLID (`G2-profiles-review-sol-r3.out` and prior rounds). Not copied: no frozen or validated spec, no qualifying verdict.
- `m3/SPEC_EVOL_GD_M3_DIAGRAM_MODEL-FROZEN-dd163ca8.md`: file exists and its name carries FROZEN, but its header states no implementation, admission, publication, consumer switch-over or review is claimed; M3 review verdicts are NOT SOLID (`.engram/scratch/design/ontology-guardian/m3/review-M3-astra-r3.out`, `.engram/scratch/design/ontology-guardian/m3/review-M3-sol-r3.out`). Not copied: no review verdict marks it frozen or validated.
- `time-reference/SPEC-time-reference-contract.md`: header status is proposed contract, tour 3 revision (2026-10-18). Not copied: not frozen or validated.
