# Architecture facts and transitions in Engram

**Design proposal.** Add `engram:architecture-facts@0.1.0` beside TOGAF and manufactured in `profiles/`.
Engram records identities, facts, evidence, membership in stable states and explicit substitutions.
Sentropic computes differences, step order, coexistence, service and data consistency, capacity and recovery.
Store no schedule, dates, intermediate configurations or safety verdicts. **A valid file does not mean a safe migration.**
Until this profile is merged, the private exchange JSON remains Sentropic's single source of truth.

## Why a data-model profile

- `engram.data-model/0.1.0` gives us keyed rows, typed attributes and directed relations with their own fields.
  See `profiles/togaf/0.1.0/profile.yaml:5–6,99–110` and `profiles/manufactured/0.1.0/profile.yaml:5–6,193–196`.
  TOGAF gives a block a separate ID on each plateau (`profiles/togaf/0.1.0/README.md:17–19`). Here the same fact can belong to many states.
- Extending the internal `archi@2` diagram draft would reuse its vocabulary but also require lifecycle labels,
  change its endpoint matrix and change its pin (`src/ontology-guardian/archi2-profile.ts:25–49,63–66`).
  Reuse its names below without importing the draft or changing which diagrams it accepts.

## Facts and their uses

Engram checks form (F). Sentropic checks states and ordering (O), dependencies (D), requests (A), retained uses (U),
write authority (W), schema compatibility (V), screen contracts (C), recovery (K) and quotas (Q).

The exchange has three maps, `elements`, `relations` and `states`. Each key is an opaque, nonempty string ID within its map.
An element identifies one resource or release line. A relation identifies one assertion, including its qualifiers.
Reuse the ID for an unchanged fact. Give a changed binding a fresh ID even if both endpoints survive (O, U, K).
Never derive identity, tier, route or version from a label.

### Elements and states

Every element has a `type` for endpoint checks, a nonempty `name` for diagnostics and a required `tier` (F, D).
Use `prod` or `preprod`. Only shared artifacts, roles and publisher bindings may have explicit `null`.
Every element except those of type `owner` carries an `owner` ID for accountability and transfer (F, U).

Line numbers for kinds refer to `src/ontology-guardian/archi2-kinds.ts` and for relations to `src/ontology-guardian/archi2-relations.ts`.
Rows marked “new” keep the exchange term. The diagram's endpoint restrictions still apply to drawings.

| Exchange type or field | Profile name and correspondence | What the check needs |
|---|---|---|
| `server` | `runtime` (kinds 38–41) | D, W identify the process, including workers and jobs. |
| `image` | `package`, form `container-image` (kinds 62–64) | V, C distinguish the release line from its running digest. |
| `screen` | `screen` (new) | C, K identify a browser release independently of its server. |
| `database` | `store`, form `database` (kinds 50–53) | W, V group accesses by physical database ID. |
| `storage` | `store` with form omitted here (kinds 50–53) | D, K track stored data. Draw `object-store`, `cache` or `file` only with evidence. |
| `schema version` | `schema version` (new) | V needs one installed `version` token per database. Null means no verified marker. |
| `secret name` | `secret name` (new) | D tracks a binding by name alone. Equal names in different namespaces have separate IDs. |
| `address` | `address` (new) | A identifies a set of HTTPS requests. |
| `owner` | `actor` (kinds 65) | F, W resolve a team or role, including a publisher. |
| Element field `owner` | `ownedBy` (relations 15) | U follows the accountable role when a resource changes hands. |
| State | `migrationUnit`, form `plateau` (kinds 92–95) | F, O identify a stable selection. Keep the exchange status distinct from diagram status. |

An address has a lowercase DNS `host`. An optional leftmost `*` or `{uuid}` matches one label or one canonical lowercase UUID.
Choose exactly one request set (F, A).

- Supply nonempty sets `methods` × `paths`. Method `*` means all methods. Paths are exact or end in `/*` for a prefix
  through the final slash. Sentropic expands `{build-hash}` using a verified manifest.
- Supply `complementOf` alone with the host. Subtract the referenced address from all requests on that host and tier.

Each state has a `status`, two independent ID lists `elements` and `relations`, and evidence.
Exactly one state is `observed` (the baseline). Its `unverified` list records gaps in element evidence (F).
Each `intended` state says what to retain or provide, including any reused digest binding. Intent grants no approval.
Optional `deferred: true` reserves an intended state with both lists empty. Skip it in comparisons (O).
Selecting two elements never selects a relation between them.

### Relations

Each relation has `from` and `to` element IDs, a `type` and evidence (F). Directions below are those in JSON.

| Exchange predicate and endpoints | Profile predicate | Use and limits of the diagram vocabulary |
|---|---|---|
| `serves` server → screen | `serves` (new) | D, A check who delivers the screen and whether its bytes come from an image or storage. |
| `depends on` server → image | `deployedAs`, reverse to package → runtime (relations 16) | V, C bind one digest to this use. |
| Other `depends on` consumer → required provider | `dependsOn` (relations 31, 52–53) | D follows required services, addresses and credentials. C uses screen → server. These pairs extend the draft matrix. |
| `reads`, `writes` server → database or storage | `accesses`, mode `read` or `write` (relations 4, 26) | V, W, K distinguish access modes. A publisher role may also write storage, an extra endpoint. |
| `contains` server → worker, database or storage<br>database → schema version<br>image or storage → screen | `partOf`, reverse to child → container (relations 13, 45–48) | D, V locate parts, installed schemas and screen bytes. These pairs need diagram support. |
| `routed to` address → server | `routesTo` (relations 23) | A selects a handler. The draft lacks the address endpoint. |
| `replaced by` old → new of the same exchange type | `replaced by` (new) | U, K record explicit substitution across states. Never infer it from a difference or select it in a state. |

Keep the following qualifiers on their own relation. F checks their shape. Sentropic compares the values.

- A server → image binding carries the running container's SHA-256 `digest` from its pod,
  or the intended digest from release evidence (V, C). Use `null` when unknown, even if a tag is known.
- A route may carry an evidenced numeric `priority`. Absent and null both leave precedence unknown (A).
- A database write requires `authority`, an owner element ID. W counts distinct logical authorities per physical
  database independently of processes, operators, accountable owners and roles allowed to change schemas.
- Each database read or write carries `accepts: [{digest, tokens}]` for that mode (V, K).
  Look up the exact server digest. `tokens` lists compatible schema tokens. `tokens: []` accepts nothing.
  `tokens: null`, a missing digest or a missing entry leave compatibility unknown. `accepts: []` leaves every digest unknown.
- A screen → server dependency carries `contract: {name: {required, offered: [{digest, value}]}}` (C, K).
  Each name has one kind globally across known requirements and offers, either version tokens or booleans.
  Record an offer only if a cited source names the handler digest. Sentropic compares the screen's `required`
  with the value for that exact digest by strict equality. `required: null`, a missing offer or `offered: []`
  means unknown. `false` is known. Never borrow tokens or offers from another digest, even in recovery.

### Evidence

Require a nonempty `source` list of locators on every element, relation and state. For membership, cite both
the state decision and the referenced fact. An element or relation has a `basis` of `live`, `team report` or `file` (F).
Resolve paths against the exchange source root and revision-qualified locators against the named repository revision.
Only a direct inventory line for that ID, tier and claim establishes observed presence. A live server does not
prove its database contents, its dependencies or a future binding. A file may establish a proposed role.

## Engram form checks (F)

Check all facts, then each state. Reject malformed input with `FACT id field` and a path. Report unknowns separately.

| Input and test | Example message | Example input that triggers it |
|---|---|---|
| Duplicate JSON keys at any depth or repeated row IDs within a catalog | `FACT till duplicate` | Two entries keyed `till` in `elements` |
| Duplicate set members, including membership and tokens | `FACT shop relations` | `["save","save"]` |
| State count, status and deferred shape | `FACT next deferred` | A deferred state lists `till` |
| Missing catalog member | `FACT next elements` | Listed `oven` has no element |
| Resolve both endpoints and check direction and types against the table | `FACT serve to` | A server serves a database |
| Both ends of each selected relation must belong to that state | `FACT next serve` | The screen exists only in the baseline |
| Required source list, nonblank locators and valid basis where required | `FACT till source` | `source: []` |
| Resolve each required `owner` to an owner element | `FACT till owner` | A server has no owner |
| Resolve database write `authority` to an owner element | `FACT save authority` | A write names the process `till` |
| An explicit owner role with ID `unknown` preserves the reference but leaves custody unproved | `UNKNOWN_OWNER till` | `till.owner` points to that role |
| Required tier and permitted null cases | `FACT till tier` | A server omits its tier |
| Address syntax, exclusive alternatives, acyclic reference to an address on the same host and tier | `FACT rest complementOf` | `rest` subtracts itself |
| Substitution endpoints must be distinct and have the same exchange type | `FACT swap to` | A screen replaces a server |
| Exclude substitutions from every state's relation list | `FACT next relations` | `next` includes `swap` |
| Recompute baseline `unverified` as exactly the set of selected element IDs lacking direct live evidence | `FACT shop unverified` | The index omits a file-only screen |
| Flag each such element and each observed binding without direct live evidence, even with verified endpoints | `UNVERIFIED save` | Only a report supports the write. Relation IDs stay out of the element index. |
| Check digest entries per access or named offer. Reject repeated known digests and malformed token sets | `FACT save accepts` | Two entries for the same digest |
| Check one value kind per contract name across requirements and offers | `FACT client contract.cart` | Required `true`, offered `"v2"` |

A correct index can still contain unknowns. Sentropic checks active writers, routing, compatibility and
cross-tier use. Both a counterexample and missing proof block the affected change.

## Lossless exchange

Use two node types, `element` with a type enum and `migrationUnit` for states. Both have key `[id]`.
Each stored predicate takes `element` at both ends, with `from` and `to` referencing its key, bounds 0..many
both ways and its own key `[id]`. The format requires one node type per end. F checks the specific pairs.
Model `owner` as a nullable foreign key via `ownedBy` (0..1 out, 0..many in). It creates no exchange relation ID.
Use typed scalar columns and `json` for lists, contracts and values whose JSON type must survive. F checks their contents.
See `src/model-schemas.ts:32–59,170–194,198–222`.

1. Use `parseStrictIJson` before building maps (`src/authoring/index.ts:22`). Check privacy and F. Refuse unsupported fields.
   Turn map keys into row IDs. Apply the tables, including both reversals, store forms and access modes.
   Preserve omitted fields and list order even where checks use sets. Refuse numbers that would lose precision.
2. For validation, project rows to an extraction with file citations and `evidence_refs` derived from locators.
   Prefix node IDs by map in this projection so an element and a state can share the same key.
   Keep exchange `source` separate from the edge endpoint and state `status` separate from review status.
   Use `validateProfileExtraction` for basic checks. It skips reference lookup when the evidence index is empty.
   F must still check sources, membership and nested fields (`src/profile-validate.ts:196–226,691–719`).
3. Export from the keyed rows. Invert the table, restore map keys and omit projection fields.
   Graph upserts group by endpoints and predicate (`src/graph.ts:49–51,236–249`), which could collapse parallel bindings.
   Studio's scalar qualifiers and replayable changes support review but cannot carry these nested facts directly
   (`src/studio-match/archive-types.ts:11–36`, `src/studio-match/evolution-types.ts:15–59`).

For every accepted document J, `export(import(J))` must equal J as JSON, ignoring only whitespace outside strings
and object key order. Compare exact strings, types, list order and presence, including absent versus null versus empty.
Reimport must yield the same keyed facts, evidence and memberships without the original document.
Upgrade older inputs separately before this test. Rename database `writes.owner` to `authority` and
convert the former `accepts: null` to `accepts: []`. Never invent a digest to fill a gap.

## Privacy

Keep production names, instances, locators, receipts, findings and views private. Publish only synthetic examples.
Record secrets by name alone, with the usual identity and evidence fields.
Before storing, logging or exporting, inspect keys and values recursively, including sources and contracts.
Refuse a secret payload or suspected credential such as a private key block, a bearer token or a URL with credentials.
Return `SECRET_VALUE` and a safe field location only. Never echo the suspect text or save a partial document.

## Example — Rye Window Bakery

The till serves a bundled order screen. The intended state keeps the till for all requests except the screen's
GET requests. A second server reads the new screen from object storage. Both servers use the same image.
All data is fictional. Each `I` locator identifies a direct inventory line for the stated fact. Each `P` locator
identifies a proposal line. `P10` cites the till digest below and its offer of cart version `v2`.

```json
{
  "elements": {
    "crew":   {"type":"owner","name":"Bakers","tier":null,"basis":"live","source":["I1"]},
    "clerk":  {"type":"owner","name":"Order clerk","tier":null,"basis":"live","source":["I2"]},
    "till":   {"type":"server","name":"Till","tier":"prod","owner":"crew","basis":"live","source":["I3"]},
    "tin":    {"type":"image","name":"Bakery bundle","tier":null,"owner":"crew","basis":"live","source":["I4"]},
    "card":   {"type":"screen","name":"Order card","tier":"prod","owner":"crew","basis":"live","source":["I5"]},
    "book":   {"type":"database","name":"Orders","tier":"prod","owner":"crew","basis":"live","source":["I6"]},
    "rev":    {"type":"schema version","name":"Order format","version":"r3","tier":"prod","owner":"crew","basis":"live","source":["I7"]},
    "page":   {"type":"address","name":"Order page","tier":"prod","owner":"crew","basis":"live","source":["I8"],
               "host":"rye.example","methods":["GET"],"paths":["/order","/crumbs/*"]},
    "rest":   {"type":"address","name":"Other requests","tier":"prod","owner":"crew","basis":"live","source":["I9"],
               "host":"rye.example","complementOf":"page"},
    "shelf":  {"type":"server","name":"Screen server","tier":"prod","owner":"crew","basis":"file","source":["P1"]},
    "bucket": {"type":"storage","name":"Screen objects","tier":"prod","owner":"crew","basis":"file","source":["P2"]},
    "menu":   {"type":"screen","name":"Order menu","tier":"prod","owner":"crew","basis":"file","source":["P3"]}
  },
  "relations": {
    "tillImage": {"from":"till","type":"depends on","to":"tin","basis":"live","source":["I10"],
                  "digest":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
    "schema":  {"from":"book","type":"contains","to":"rev","basis":"live","source":["I11"]},
    "lookup":  {"from":"till","type":"reads","to":"book","basis":"live","source":["I12"],
                "accepts":[{"digest":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","tokens":null}]},
    "save":    {"from":"till","type":"writes","to":"book","authority":"clerk","basis":"live","source":["I13"],
                "accepts":[{"digest":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","tokens":["r3"]}]},
    "other":   {"from":"rest","type":"routed to","to":"till","priority":1,"basis":"live","source":["I14"]},
    "packed":  {"from":"tin","type":"contains","to":"card","basis":"live","source":["I15"]},
    "inline":  {"from":"till","type":"serves","to":"card","basis":"live","source":["I16"]},
    "toTill":  {"from":"page","type":"routed to","to":"till","priority":1,"basis":"live","source":["I17"]},
    "shelfImage": {"from":"shelf","type":"depends on","to":"tin","basis":"file","source":["P4"],
                   "digest":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
    "publish": {"from":"crew","type":"writes","to":"bucket","basis":"file","source":["P5"]},
    "stored":  {"from":"bucket","type":"contains","to":"menu","basis":"file","source":["P6"]},
    "fetch":   {"from":"shelf","type":"reads","to":"bucket","basis":"file","source":["P7"]},
    "serve":   {"from":"shelf","type":"serves","to":"menu","basis":"file","source":["P8"]},
    "toShelf": {"from":"page","type":"routed to","to":"shelf","priority":1,"basis":"file","source":["P9"]},
    "client":  {"from":"menu","type":"depends on","to":"till","basis":"file","source":["P10"],
                "contract":{"cart":{"required":"v2","offered":[
                  {"digest":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","value":"v2"}]}}},
    "swap":    {"from":"card","type":"replaced by","to":"menu","basis":"file","source":["P11"]}
  },
  "states": {
    "shop": {"status":"observed","source":["I18"],"unverified":[],
      "elements":["crew","clerk","till","tin","card","book","rev","page","rest"],
      "relations":["tillImage","schema","lookup","save","other","packed","inline","toTill"]},
    "next": {"status":"intended","source":["P12"],
      "elements":["crew","clerk","till","tin","book","rev","page","rest","shelf","bucket","menu"],
      "relations":["tillImage","schema","lookup","save","other","shelfImage","publish","stored","fetch","serve","toShelf","client"]}
  }
}
```

`swap` belongs to neither state. In `next`, `GET /order` goes to the shelf and `POST /order` still goes to the till.
F passes. The write `save` accepts `r3`. The one unknown for V is whether the read `lookup` accepts it for this digest.

## Later views

- One future `archimate@2` overview shows non-deferred states as plateaus and the gaps between them. Use the element
  and relation ID differences from Sentropic. For `archi@2`, derive `plateauIds` by inverting membership (kinds 14)
  and map IDs reversibly to `entity:` references. Show replacements only where an explicit substitution applies.
- One detail view per transition supplied by Sentropic shows the two selections, retained and changed bindings,
  owner references, evidence gaps and substitutions. Link back to the original IDs. Mark unsupported pairs
  separately until the drawing vocabulary can express them. Neither view writes facts back.

## Build plan

1. Declare and pin the draft profile. Test keys, endpoint declarations and the two reversed predicates.
2. Add the private importer, F and privacy checks. Test every refusal and unknown above, including a suspected
   secret in a source locator. Assert that diagnostics contain none of its value.
3. Add export. Round-trip the bakery, parallel bindings, deferred intentions, null, absent and empty values.
   Change only a relation selection and verify that both element lists survive unchanged.

Open questions for Sentropic include how to encode version tokens, which consumer and provider types may use
`depends on` and how to resolve private inventory lines. Diagram support for new endpoints also remains open.
