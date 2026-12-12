// L08c fix r1 (M1): the module boundary, read from the TypeScript AST instead of
// from the text. Every module reference of every eval source and of the three
// offline entry modules is inspected — static import, re-export, `import =`,
// `import(...)` type, dynamic import, `require` and the property-based loading
// calls — with its specifier normalized (`node:net`, `net` and `dns/promises` are
// the same door), type-only references told apart from runtime ones, and the mesh
// host allowed exactly one lazy value reference, in the one module that owns it.
//
// L08c fix r2 (M1): laziness is execution, not containment. The designated loader
// must sit in a body that does not run where it is written, and the fixtures below
// pin that a scan which only looks for "inside a function", or only for a bare
// `require` identifier, reports the eager and property forms as absent.
//
// L08c fix r3 (M1): the invocation ancestry of `.call`/`.apply`, the computed loader
// spellings (element access, a stored `createRequire` result, `require.resolve` with
// an options argument) and the conservative eager rule — a declaration the module
// references outside a function body is not deferred — each get a fixture that the
// scan one fix round older reports the other way round.
import { describe, expect, it } from "vitest";
import { doorBuiltinOf, isMeshHostSpecifier, isMeshPackageSpecifier } from "./helpers/eval-module-doors.js";
import { globalEgressReferencesOf, sourceFilesUnder } from "./helpers/eval-module-files.js";
import { parseModuleReferences, referencesOf } from "./helpers/eval-module-scan.js";

const OFFLINE_ENTRIES = [
  "src/citation-validator/export.ts",
  "src/citation-validator/resume.ts",
  "src/citation-validator/schemas.ts",
];
const MESH_OWNER = "src/eval/judge-mesh-runtime.ts";
const MESH_LOADER = "loadJudgeMeshRuntime";
const EVAL_SOURCES = sourceFilesUnder("src/eval");
const SCANNED = [...EVAL_SOURCES, ...OFFLINE_ENTRIES];

/** One door import per execution context: an IIFE, a module-scope call, a declaration, a nested body. */
const EXECUTION_FIXTURE = [
  'export const opened = (async () => import("../scrap/mesh-host.js"))();',
  'function openMesh() { return import("node:dns"); }',
  'export const socket = openMesh();',
  `export async function ${MESH_LOADER}() { return import("node:net"); }`,
  "export const deferred = (function moduleScope() { const inner = () => import(\"node:tls\"); return inner; })();",
];

/** Every property-based loading form, plus the computed and the non-door control. */
const PROPERTY_FIXTURE = [
  'const a = process.mainModule.require("node:dns");',
  'const b = require.resolve("node:net");',
  'const c = createRequire(__filename)("node:tls");',
  'const d = module.createRequire(__filename)("dns/promises");',
  'const e = import.meta.resolve("node:http2");',
  "const f = process.mainModule.require(computedName);",
  'const g = require("./local.js");',
];

/** The three in-place invocations of a function value, and the same body kept as a value. */
const INVOCATION_FIXTURE = [
  'export const applied = (function viaApply() { return import("node:dns"); }).apply(null);',
  'export const called = (function viaCall() { return import("node:net"); }).call(null);',
  'export const element = (function viaElement() { return import("node:tls"); })["call"](null);',
  'export const deferred = function viaDeferred() { return import("node:http2"); };',
];

/** The loaders a scan that reads only `require(...)` and `.require(...)` misses. */
const COMPUTED_FIXTURE = [
  'const a = process["require"]("node:dns");',
  'const b = require["resolve"]("node:net");',
  'const c = require.resolve("node:http", { paths: [__dirname] });',
  'const d = module.createRequire(__filename); const e = d("node:tls");',
];

/** A loader declaration that module initialisation merely names, and the quiet control. */
const EAGER_REFERENCE_FIXTURE = [
  `export function ${MESH_LOADER}() { return import("../scrap/mesh-host.js"); }`,
  `export const preload = ${MESH_LOADER};`,
  `export const booted = Promise.resolve().then(${MESH_LOADER});`,
];
const QUIET_LOADER_FIXTURE = [
  `export function ${MESH_LOADER}() { return import("../scrap/mesh-host.js"); }`,
];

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
    // Exactly one runtime reference: the lazy door of the module that owns it, in the
    // body of the loader declaration the scan names.
    expect(hostReferences.filter((ref) => !ref.typeOnly)).toEqual([{
      rel: MESH_OWNER, kind: "dynamic-import", specifier: "../scrap/mesh-host.js", typeOnly: false,
      lazy: true, enclosingFunction: MESH_LOADER, line: expect.any(Number),
    }]);
    // Everything else is type-only, i.e. erased at runtime, and in that same module.
    expect(hostReferences.filter((ref) => ref.typeOnly).map((ref) => `${ref.rel}:${ref.kind}`)).toEqual([
      `${MESH_OWNER}:import`,
    ]);
    // The owner lazy-loads nothing else, so the door stays the only deferred load.
    expect(referencesOf(MESH_OWNER).filter((ref) => ref.kind === "dynamic-import")).toHaveLength(1);
    // Nothing in the owner loads at module scope: the one runtime reference is deferred.
    expect(referencesOf(MESH_OWNER).filter((ref) => !ref.typeOnly)
      .map((ref) => `${ref.kind} lazy=${ref.lazy} in=${ref.enclosingFunction}`))
      .toEqual([`dynamic-import lazy=true in=${MESH_LOADER}`]);
  });

  it("module_scan_reports_eager_loaders_and_property_loads", () => {
    // Same door, four execution contexts: only the two bodies that run on call are lazy.
    const contexts = parseModuleReferences("fixture/execution-context.ts", EXECUTION_FIXTURE.join("\n"));
    expect(contexts.map((ref) => `${ref.kind} ${ref.specifier} lazy=${ref.lazy} in=${ref.enclosingFunction}`)).toEqual([
      "dynamic-import ../scrap/mesh-host.js lazy=false in=null",
      "dynamic-import node:dns lazy=false in=openMesh",
      `dynamic-import node:net lazy=true in=${MESH_LOADER}`,
      "dynamic-import node:tls lazy=true in=inner",
    ]);
    // And the eager ones are not hidden: they still normalize to the door they open.
    expect(contexts.map((ref) => doorBuiltinOf(ref.specifier))).toEqual([null, "dns", "net", "tls"]);
    expect(isMeshHostSpecifier("fixture/execution-context.ts", contexts[0]?.specifier ?? null)).toBe(true);
    // Every property-based loading form carries its specifier; only the bare `require`
    // of a local module is not a door.
    const loads = parseModuleReferences("fixture/property-loads.ts", PROPERTY_FIXTURE.join("\n"));
    expect(loads.map((ref) => `${ref.kind} ${ref.specifier}`)).toEqual([
      "require-property node:dns",
      "require-resolve node:net",
      "create-require node:tls",
      "create-require dns/promises",
      "import-meta-resolve node:http2",
      "require-property null",
      "require ./local.js",
    ]);
    expect(loads.map((ref) => doorBuiltinOf(ref.specifier))).toEqual(["dns", "net", "tls", "dns", "http2", null, null]);
    // A computed specifier stays visible as computed, so the invariant above can refuse it.
    expect(loads.filter((ref) => ref.specifier === null).map((ref) => ref.kind)).toEqual(["require-property"]);
  });

  it("module_scan_reads_call_and_apply_invocation_ancestry", () => {
    // Fix r3 (1): the immediate parent of the body is the member access, not the call,
    // so an ancestry read one level short reports these eager bodies as deferred.
    const invoked = parseModuleReferences("fixture/invocation.ts", INVOCATION_FIXTURE.join("\n"));
    expect(invoked.map((ref) => `${ref.kind} ${ref.specifier} lazy=${ref.lazy}`)).toEqual([
      "dynamic-import node:dns lazy=false",
      "dynamic-import node:net lazy=false",
      "dynamic-import node:tls lazy=false",
      "dynamic-import node:http2 lazy=true",
    ]);
  });

  it("module_scan_reads_element_access_and_stored_require_loads", () => {
    // Fix r3 (2): element-access members, a stored `createRequire` result and
    // `require.resolve` with an options argument are module references too.
    const computed = parseModuleReferences("fixture/computed-loads.ts", COMPUTED_FIXTURE.join("\n"));
    expect(computed.map((ref) => `${ref.kind} ${ref.specifier}`)).toEqual([
      "require-property node:dns",
      "require-resolve node:net",
      "require-resolve node:http",
      "create-require node:tls",
    ]);
    expect(computed.map((ref) => doorBuiltinOf(ref.specifier))).toEqual(["dns", "net", "http", "tls"]);
  });

  it("module_scan_treats_a_module_scope_loader_reference_as_eager", () => {
    // Fix r3 (3): the conservative rule. A loader the module only names at module
    // scope can still run during initialisation, so its body is not deferred.
    const named = parseModuleReferences("fixture/eager-reference.ts", EAGER_REFERENCE_FIXTURE.join("\n"));
    expect(named.map((ref) => `${ref.kind} lazy=${ref.lazy} in=${ref.enclosingFunction}`))
      .toEqual([`dynamic-import lazy=false in=${MESH_LOADER}`]);
    // The control: the same declaration, never named at module scope, stays deferred.
    const quiet = parseModuleReferences("fixture/quiet-loader.ts", QUIET_LOADER_FIXTURE.join("\n"));
    expect(quiet.map((ref) => `${ref.kind} lazy=${ref.lazy} in=${ref.enclosingFunction}`))
      .toEqual([`dynamic-import lazy=true in=${MESH_LOADER}`]);
  });
});
