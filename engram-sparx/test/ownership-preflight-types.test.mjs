// node --test scripts/sparx/test/ownership-preflight-types.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { populate, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { normalize } from "../lib/model.mjs";
import { guid } from "../lib/plan.mjs";
import { generate, inMemoryPrerequisite } from "../sparx.mjs";
import { FP, FP2, allOk, overlay, pair, refusedBy } from "./helpers.mjs";

test("connector ownership: a referenced owner owns both ends; any other owner too, unless the model owns what no reference provides", () => {
  const { own, g, references } = pair();
  // With root.ownership "model" a connector belongs to the model unless its entry says otherwise (no inference from
  // its ends): the connectors of EX-CONCEPT name their entry there.
  const withLink = (c, elements = [], root = {}) => {
    const m = overlay(); Object.assign(m.root, root); m.elements.push(...elements);
    if (root.ownership) m.connectors = m.connectors.map((x) => (["real-1", "nl-1"].includes(x.id) ? x : { ...x, entry: "EX-CONCEPT" }));
    m.connectors.push(c);
    return m;
  };
  const prerequisites = () => [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi: own.xmi })];
  // Without root.ownership (bundle and emit models): an owner other than the model's entry owns both ends, referenced or not.
  assert.throws(() => generate(withLink({ id: "odd-1", entry: "EX-B", type: "Association", source: "do-person", target: "bo-alpha" }), { references }),
    /connector odd-1: owner entry EX-B does not own both its ends \(do-person of EX-GAP, bo-alpha of EX-CONCEPT\); only the model's own entry EX-GAP may link elements of other entries/);
  assert.throws(() => generate(withLink({ id: "odd-2", entry: "EX-CONCEPT", type: "Association", source: "bo-alpha", target: "it-person" }), { references }), /connector odd-2: owner entry EX-CONCEPT does not own both its ends \(bo-alpha of EX-CONCEPT, it-person of EX-B\); a connector of the referenced entry EX-CONCEPT is found between two of its elements only/);
  assert.throws(() => generate(withLink({ id: "odd-3", entry: "EX-B", type: "Association", source: "bo-alpha", target: "bo-delta" }), { references }), /connector odd-3: owner entry EX-B does not own both its ends/);
  // No creation on behalf of an entry for a connector with one end only of that entry (the rule of 7adf807 is gone).
  assert.throws(() => generate(withLink({ id: "map-2", entry: "EX-B", type: "Association", source: "it-person", target: "bo-alpha" }), { references }), /connector map-2: owner entry EX-B does not own both its ends/);
  // The model's own entry may not link two referenced elements either (R-B).
  assert.throws(() => generate(withLink({ id: "odd-4", entry: "EX-GAP", type: "Association", source: "bo-alpha", target: "bo-delta" }), { references }), /connector odd-4 is new but both its ends \(bo-alpha, bo-delta\) are referenced elements/);
  // root.ownership "model": what no referenced entry provides is the model's own - GUID in the model's namespace over
  // "<entry>/<id>", engram_id "<entry>/<id>" kept as the binding. Elements and connectors alike; R-B and the referenced
  // owner rule unchanged.
  const mine = { ownership: "model" };
  const owned = generate(withLink({ id: "map-2", entry: "EX-B", type: "Association", source: "it-person", target: "bo-alpha" }, [], mine), { references, prerequisites: prerequisites() });
  allOk(owned);
  const map2 = owned.plan.connectors.find((c) => c.id === "map-2"), person = owned.plan.elements.find((e) => e.id === "it-person");
  assert.deepEqual([map2.owner, map2.ref, map2.guid, map2.tags], ["EX-B", false, guid("EX-GAP", "connector", "EX-B/map-2"), [["engram_id", "EX-B/map-2"]]]);
  assert.deepEqual([person.ref, person.guid, person.tags], [false, guid("EX-GAP", "element", "EX-B/it-person"), [["engram_id", "EX-B/it-person"]]]);
  assert.notEqual(person.guid, guid("EX-B", "element", "it-person"));
  allOk(generate(withLink({ id: "odd-1", entry: "EX-B", type: "Association", source: "do-person", target: "bo-alpha" }, [], mine), { references, prerequisites: prerequisites() }));
  assert.throws(() => generate(withLink({ id: "odd-2", entry: "EX-CONCEPT", type: "Association", source: "bo-alpha", target: "it-person" }, [], mine), { references }), /connector odd-2: owner entry EX-CONCEPT does not own both its ends/);
  // ... and an unbound connector between two referenced elements is the model's, so new: R-B refuses it.
  assert.throws(() => generate(withLink({ id: "odd-4", type: "Association", source: "bo-alpha", target: "bo-delta" }, [], mine), { references }), /connector odd-4 is new but both its ends \(bo-alpha, bo-delta\) are referenced elements/);
  assert.throws(() => normalize(withLink({ id: "x", type: "Association", source: "do-person", target: "bo-alpha" }, [], { ownership: "owner" })), /root\.ownership "owner" \(absent, or model\)/);
  assert.throws(() => generate(withLink({ id: "a/b", type: "Association", source: "do-person", target: "bo-alpha" }), { references }), /a connector id cannot hold "\/"/);
  // The mapping case: the model's entry links an element of one entry to an element of another.
  const mapped = generate(withLink({ id: "map-1", type: "Realization", source: "do-person", target: "it-person" }), { references, prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi: own.xmi })] });
  allOk(mapped);
  assert.deepEqual(["real-1", "map-1"].map((id) => mapped.plan.connectors.find((c) => c.id === id).owner), ["EX-GAP", "EX-GAP"]);
  // A note link of a referenced entry has no engram_id to be found by: refused at planning.
  const note = { id: "n-ref", package: "pk", name: "Note", type: "Note", notes: "x", tags: { engram_id: "EX-CONCEPT/n-ref" } };
  assert.throws(() => generate(withLink({ id: "nl-ref", type: "Association", source: "n-ref", target: "bo-alpha" }, [note]), { references }), /connector nl-ref: a note link owned by the referenced entry EX-CONCEPT is not supported/);
  // Every referenced connector of the plan runs between two referenced elements of its own entry...
  for (const c of g.plan.connectors.filter((x) => x.ref)) for (const end of [c.src, c.dst]) assert.deepEqual([g.plan.elements.find((e) => e.id === end).owner, g.plan.elements.find((e) => e.id === end).ref], [c.owner, true]);
  // ... and the builder refuses, on its own, a plan altered to say otherwise.
  const forged = g.js.replace(/("id": "r-alpha-bravo",\s+"entry": )"EX-CONCEPT"/, '$1"EX-GAP"');
  assert.notEqual(forged, g.js);
  const mock = createEaMock({});
  runInMock(own.js, { mock });
  refusedBy(forged, mock, /PREFLIGHT REFUSED: referenced connector r-alpha-bravo is declared in EX-GAP but its ends \(bo-alpha, bo-bravo\) are not both referenced elements of that entry/);
});

test("preflight fails closed: unreadable repository, duplicate provenance or identity tagged values", () => {
  const { own, g } = pair();
  const imported = () => { const mock = createEaMock({}); runInMock(own.js, { mock }); return { mock, root: mock.saved.packages.find((p) => p.Name.startsWith("EX-CONCEPT (import")) }; };
  const addTag = (owner, name, value) => { const t = owner.TaggedValues.AddNew(name, value); assert.equal(t.Update(), true); };
  // A collection that cannot be refreshed, a package whose element cannot be read: no partial inspection.
  const offline = imported();
  offline.mock.model.Packages.Refresh = () => { throw new Error("RPC server unavailable"); };
  refusedBy(g.js, offline.mock, /PREFLIGHT FAILED: the repository could not be inspected \(RPC server unavailable\)/);
  const denied = imported();
  Object.defineProperty(denied.root, "Element", { enumerable: false, get() { throw new Error("access denied"); } });
  refusedBy(g.js, denied.mock, /PREFLIGHT FAILED: the repository could not be inspected \(access denied\)/);
  const bare = imported();
  bare.root.Element = null;
  refusedBy(g.js, bare.mock, /PREFLIGHT FAILED: .*package 'EX-CONCEPT \(import [^']+' \(id \d+\) has no readable element/);
  // A model root node has no element, legitimately: the import under it is still found (every mock run relies on it).
  assert.equal(imported().mock.model.Element, null);
  // Two engram_fingerprint (the right one first), two engram_entry: never the first occurrence.
  const twoPrints = imported();
  addTag(twoPrints.root.Element, "engram_fingerprint", FP2);
  refusedBy(g.js, twoPrints.mock, /PREREQUISITE AMBIGUOUS: the package 'EX-CONCEPT \(import [^']+' carries 1 engram_entry and 2 engram_fingerprint among 3 tagged values; exactly one of each and nothing else/);
  // R-A is exactly two tagged values: a root with a third one is not recognised as the import either.
  const third = imported();
  addTag(third.root.Element, "autre", "1");
  refusedBy(g.js, third.mock, /PREREQUISITE AMBIGUOUS: .* carries 1 engram_entry and 1 engram_fingerprint among 3 tagged values/);
  const twoEntries = imported();
  addTag(twoEntries.root.Element, "engram_entry", "EX-OTHER");
  refusedBy(g.js, twoEntries.mock, /PREREQUISITE AMBIGUOUS: .* carries 2 engram_entry and 1 engram_fingerprint/);
  // An element or a connector of the import with two engram_id.
  const twoIds = imported();
  addTag(twoIds.mock.saved.elements.find((e) => e.Name === "Delta"), "engram_id", "bo-autre");
  refusedBy(g.js, twoIds.mock, /PREREQUISITE AMBIGUOUS: .* with engram_id bo-delta \(one of them carries 2 engram_id tagged values\)/);
  const twoLinkIds = imported();
  addTag(twoLinkIds.mock.saved.connectors.find((c) => c.Name === "holds"), "engram_id", "r-autre");
  refusedBy(g.js, twoLinkIds.mock, /PREREQUISITE AMBIGUOUS: connector r-alpha-bravo of EX-CONCEPT carries 2 engram_id tagged values/);
  // The qualified form is not a second key: in its owner's import an element is found by its bare engram_id only.
  const qualified = imported();
  qualified.mock.saved.elements.find((e) => e.Name === "Delta").TaggedValues.all[0].$db.Value = "EX-CONCEPT/bo-delta";
  refusedBy(g.js, qualified.mock, /PREREQUISITE MISSING: .* has no element with engram_id bo-delta/);
});

test("referenced connector type: base type, short and qualified stereotype must all agree", () => {
  const { own, g } = pair();
  const tampered = (change, pattern) => {
    const mock = createEaMock({});
    runInMock(own.js, { mock });
    Object.assign(mock.saved.connectors.find((c) => c.Name === "holds").$db, change);
    refusedBy(g.js, mock, pattern);
  };
  tampered({ FQStereotype: "Autre::ArchiMate_Association" }, /connector r-alpha-bravo of EX-CONCEPT is not a ArchiMate3::ArchiMate_Association in the import found: read Type 'Association', Stereotype 'ArchiMate_Association', FQStereotype 'Autre::ArchiMate_Association', StereotypeEx 'ArchiMate_Association', MetaType 'Association', ends aggregation 0 \/ 0; expected Type Association, Stereotype 'ArchiMate_Association', FQStereotype 'ArchiMate3::ArchiMate_Association', MetaType 'Association' \(measured on EA 17.1; ends not compared\)/);
  tampered({ Type: "Dependency" }, /is not a ArchiMate3::ArchiMate_Association in the import found: read Type 'Dependency', /);
  tampered({ Stereotype: "", FQStereotype: "" }, /is not a ArchiMate3::ArchiMate_Association/);
  // Plain UML: a stereotyped connector of the right base type is not the plain one.
  const base = { format: "engram-sparx-model/1", root: { name: "Base", entry: "E1", fingerprint: FP }, elements: [{ id: "a", name: "a", type: "Entity" }, { id: "b", name: "b", type: "Entity" }], connectors: [{ id: "r1", type: "Relationship", source: "a", target: "b", sourceCard: "1", targetCard: "0..*" }], diagrams: [] };
  const first = generate(base);
  const over = { format: "engram-sparx-model/1", root: { name: "Vue", entry: "E2", fingerprint: FP2 }, elements: [...base.elements.map((e) => ({ ...e, tags: { engram_id: "E1/" + e.id } })), { id: "c", name: "c", type: "Entity" }],
    connectors: [...base.connectors, { id: "r2", type: "Relationship", source: "c", target: "a", sourceCard: "0..*", targetCard: "1" }], diagrams: [{ id: "d", name: "d", kind: "erd", elements: ["a", "b", "c"] }] };
  const second = generate(over, { references: [{ entry: "E1", fingerprint: FP }], prerequisites: [inMemoryPrerequisite({ entry: "E1", js: first.js, xmi: first.xmi })] });
  allOk(second);
  const mock = createEaMock({});
  runInMock(first.js, { mock });
  mock.saved.connectors[0].$db.Stereotype = "trace";
  refusedBy(second.js, mock, /connector r1 of E1 is not a Association in the import found: read Type 'Association', Stereotype 'trace', FQStereotype '', /);
  // ... nor is one whose qualified stereotype alone is set.
  const tamper = (js, change, pattern) => { const m = createEaMock({}); runInMock(first.js, { mock: m }); change(m.saved.connectors[0]); refusedBy(js, m, pattern); };
  tamper(second.js, (c) => { c.$db.FQStereotype = "Profil::trace"; }, /connector r1 of E1 is not a Association in the import found: read Type 'Association', Stereotype '', FQStereotype 'Profil::trace', /);
  // Plain UML association, aggregation and composition share base type and (no) stereotype: the end aggregation tells them apart.
  tamper(second.js, (c) => { c.ClientEnd.$db.Aggregation = 2; }, /connector r1 of E1 is not a Association in the import found: read Type 'Association', .*ends aggregation 2 \/ 0; expected Type Association, no stereotype, ends aggregation 0 \/ 0\./);
  tamper(second.js, (c) => { c.SupplierEnd.$db.Aggregation = 1; }, /ends aggregation 0 \/ 1; expected Type Association, no stereotype, ends aggregation 0 \/ 0\./);
  const whole = { ...base, connectors: [{ id: "r1", type: "Composition", source: "a", target: "b" }] };
  const firstWhole = generate(whole);
  const secondWhole = generate({ ...over, connectors: [whole.connectors[0], over.connectors[1]] }, { references: [{ entry: "E1", fingerprint: FP }], prerequisites: [inMemoryPrerequisite({ entry: "E1", js: firstWhole.js, xmi: firstWhole.xmi })] });
  allOk(secondWhole);
  const flat = createEaMock({});
  runInMock(first.js, { mock: flat }); // the owner imported a plain association where the plan expects a composition
  refusedBy(secondWhole.js, flat, /connector r1 of E1 is not a Association in the import found: .*ends aggregation 0 \/ 0; expected Type Association, no stereotype, ends aggregation 2 \/ 0\./);
  // Lookup is among the connectors of the owner's root. A link another import attached to a referenced element, with
  // the same bare engram_id, is not a candidate (no false refusal); a second one inside the root is a duplicate.
  const foreign = createEaMock({});
  const outsidePkg = populate(foreign);
  runInMock(first.js, { mock: foreign });
  const a = foreign.saved.elements.find((e) => e.Name === "a" && e.$createdAs === "Class" && e.Stereotype === "entity");
  const tagged = (from, to) => { const c = from.Connectors.AddNew("", "Association"); c.SupplierID = to.ElementID; assert.equal(c.Update(), true); const tv = c.TaggedValues.AddNew("engram_id", "r1"); assert.equal(tv.Update(), true); };
  tagged(a, outsidePkg.Elements.all[0]);
  tagged(outsidePkg.Elements.all[0], a);
  foreign.mark();
  assert.match(runInMock(second.js, { mock: foreign }).verdict, /^engram-sparx RESULT: OK - E2 /);
  const twin = createEaMock({});
  runInMock(first.js, { mock: twin });
  const b = twin.saved.elements.find((e) => e.Name === "b");
  tagged(b, twin.saved.elements.find((e) => e.Name === "a")); // on another source element, inside the root
  refusedBy(second.js, twin, /PREREQUISITE AMBIGUOUS: connector r1 of E1 found 2 time\(s\) in the import found/);
});
