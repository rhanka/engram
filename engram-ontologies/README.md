# Engram ontologies

The catalogue lists versioned editions, their content pins, and the SHA-256 of
each view and provenance record. Client sourcing 0.1.0 defines the reusable
model. France identity 0.1.0 adds issuer identities from GLEIF and INSEE. See
the edition README for attribution and field coverage.

Change management 0.1.0 defines a draft core for organisational change,
adoption and evidence. Its edition includes 14 public method mappings and
lists 11 optional private extensions in the catalogue.
[Change management edition](profiles/change-management/0.1.0/README.md)

## Attach the private France pack

With authorized access, check out the private repository named by
`optionalPack.locator` in the France edition of `registry/catalogue.v1.json`.
From a project with this package installed, run one command with the pack
directory from that checkout:

```sh
node node_modules/@sentropic/engram-ontologies/attach-pack.mjs ./engram-ontologies-private/client-sourcing-fr-indices/0.1.0/ > france-attached.json
```

The command verifies the catalogue's France content and bundle pins, the base
manifest, the private pack bundle digest, and the SHA-256 of every listed file.
It writes the combined inventory using the France profile coordinate for local
use. Observe the access and reuse terms supplied with the private pack.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
