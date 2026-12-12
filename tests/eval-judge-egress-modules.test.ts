// L08c fix r1 (M1): the module boundary, read from the TypeScript AST instead of
// from the text. Every module reference of every eval source and of the three
// offline entry modules is inspected — static import, re-export, `import =`,
// `import(...)` type, dynamic import, `require` — with its specifier normalized
// (`node:net`, `net` and `dns/promises` are the same door), type-only references
// told apart from runtime ones, and the mesh host allowed exactly one lazy value
// reference, in the one module that owns it.
import { describe, expect, it } from "vitest";
import {
  doorBuiltinOf, globalEgressReferencesOf, isMeshHostSpecifier, isMeshPackageSpecifier, referencesOf, sourceFilesUnder,
} from "./helpers/eval-module-scan.js";

const OFFLINE_ENTRIES = [
  "src/citation-validator/export.ts",
  "src/citation-validator/resume.ts",
  "src/citation-validator/schemas.ts",
];
const MESH_OWNER = "src/eval/judge-mesh-runtime.ts";
const EVAL_SOURCES = sourceFilesUnder("src/eval");
const SCANNED = [...EVAL_SOURCES, ...OFFLINE_ENTRIES];

describe("eval judge offline zero-egress boundary (L08c, NOTE-D-L08 s4)", () => {
  it("eval_sources_import_no_process_or_mesh_door", () => {
    expect(EVAL_SOURCES.length).toBeGreaterThan(50);
    const scanned = SCANNED.map((rel) => ({ rel, references: referencesOf(rel) }));
    // A process or network builtin, in any reference form and either specifier spelling.
    expect(scanned.flatMap(({ rel, references }) => references
      .filter((ref) => doorBuiltinOf(ref.specifier) !== null)
      .map((ref) => ({ rel, line: ref.line, specifier: ref.specifier })))).toEqual([]);
    // The globals that egress with no import at all.
    expect(SCANNED.flatMap((rel) => globalEgressReferencesOf(rel).map((hit) => `${rel}:${hit}`))).toEqual([]);
    // The optional mesh peer, with or without a subpath, is not referenced here either.
    expect(scanned.flatMap(({ rel, references }) => references
      .filter((ref) => isMeshPackageSpecifier(ref.specifier))
      .map((ref) => ({ rel, line: ref.line, specifier: ref.specifier })))).toEqual([]);
    // A computed specifier would hide its target from this scan.
    expect(scanned.flatMap(({ rel, references }) => references
      .filter((ref) => ref.specifier === null)
      .map((ref) => ({ rel, kind: ref.kind, line: ref.line })))).toEqual([]);
  });

  it("mesh_host_is_one_lazy_value_import_and_otherwise_type_only", () => {
    const hostReferences = SCANNED.flatMap((rel) => referencesOf(rel)
      .filter((ref) => isMeshHostSpecifier(rel, ref.specifier))
      .map((ref) => ({ rel, ...ref })));
    // Exactly one runtime reference: the lazy door of the module that owns it.
    expect(hostReferences.filter((ref) => !ref.typeOnly)).toEqual([{
      rel: MESH_OWNER, kind: "dynamic-import", specifier: "../scrap/mesh-host.js", typeOnly: false, lazy: true,
      line: expect.any(Number),
    }]);
    // Everything else is type-only, i.e. erased at runtime, and in that same module.
    expect(hostReferences.filter((ref) => ref.typeOnly).map((ref) => `${ref.rel}:${ref.kind}`)).toEqual([
      `${MESH_OWNER}:import`,
    ]);
    // The owner lazy-loads nothing else, so the door stays the only deferred load.
    expect(referencesOf(MESH_OWNER).filter((ref) => ref.kind === "dynamic-import")).toHaveLength(1);
  });
});
