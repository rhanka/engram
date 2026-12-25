# France issuer identity 0.1.0

The inventory contains issuer names, registered legal names, LEIs,
registration jurisdictions, SIRENs and NAF Rev. 2 divisions. The registered
jurisdiction comes from the GLEIF jurisdiction field. Where a verified legal
unit could not be found, SIREN and NAF division are recorded as unknown.
The inventory is ordered by issuer key. Its coverage is a curated sample.

Each identity fact links to one or more extracts by `supportedBy`. Each
extract names its source and field locator. Industry division codes are the
first two digits of the Sirene legal unit's principal activity code. The
sector labels identify the codes, and the sector URLs point to INSEE.

- **GLEIF LEI Register.** Global Legal Entity Identifier Foundation (GLEIF).
  Record URLs and reading dates are in the evidence. LEI Access Service data
  are made available under CC0. [GLEIF LEI Data Terms of Use](https://www.gleif.org/en/meta/lei-data-terms-of-use)
- **Base Sirene, legal units.** Produced by the Institut national de la
  statistique et des études économiques (INSEE), accessed through the French
  government's company search API on 2026-12-25. The published legal-unit
  stock was updated 2026-12-01, and the data.gouv.fr dataset metadata was
  updated 2026-12-02. The stock and the search API have separate update cycles.
  Sirene data are reused under Licence Ouverte 2.0.
  [Sirene publication and licence](https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret/)
  [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/)
- **NAF Rev. 2 classification codes.** Institute and version are identified
  in the source records. [INSEE NAF Rev. 2](https://www.insee.fr/en/metadonnees/nafr2)

The MIT licence covers the Engram profile and original accompanying material.
The register data retain their source terms. See the package README for the
optional private attachment and its separate source terms.
