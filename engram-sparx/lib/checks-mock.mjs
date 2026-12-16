// @ts-check
// Execution of a builder in the EA mock (node:vm, after the static checks) and the pre-existing content of a rehearsal.
import vm from "node:vm";
import { createEaMock } from "./ea-mock.mjs";

// Measured: the largest builder at hand (a gap set, 48 elements, 94 connectors and note links) runs in about 13 ms
// in the mock. 10 s is the limit of one execution; nothing calls for more.
const VM_TIMEOUT_MS = 10000;

/**
 * Execute a builder against a fresh mock, or against `options.mock` (a repository that already holds content).
 * options.globals: more globals of the console, e.g. { ENGRAM_SPARX_VERIFY: true }; `context` shows them after the run.
 * A run during which the console closed (see createEaMock) has no verdict: `closed` names the call that closed it.
 * The mock stays closed: a later run against it is refused.
 * @param {string} code
 * @param {any} [options] createEaMock options, plus mock and globals
 * @returns {{ verdict: any, closed?: string, mock: any, context: object }}
 */
export function runInMock(code, options = {}) {
  const mock = options.mock ?? createEaMock(options);
  if (mock.closed) throw new Error(`runInMock: the console of this mock was closed by ${mock.closed}`);
  const context = { ...mock.globals, ...(options.globals ?? {}) };
  let verdict;
  try { verdict = vm.runInNewContext(code, context, { timeout: VM_TIMEOUT_MS }); } catch (e) { if (!mock.closed) throw e; }
  return mock.closed ? { verdict: undefined, closed: mock.closed, mock, context } : { verdict, mock, context };
}

/**
 * Pre-existing content with look-alikes of imported objects: same names and bare engram_id, outside any import root.
 * @param {any} mock
 * @param {any} [parent] the package that receives it (default: the selected package)
 * @returns {any} the package created
 */
export function populate(mock, parent = mock.selected) {
  const pkg = parent.Packages.AddNew("Existing content", "Package"); pkg.Update();
  const a = pkg.Elements.AddNew("Alpha", "Class"); a.Notes = "pre-existing"; a.Update();
  const b = pkg.Elements.AddNew("Autre", "Class"); b.Update();
  for (const [el, id] of [[a, "bo-alpha"], [b, "bo-bravo"]]) { const t = el.TaggedValues.AddNew("engram_id", id); t.Update(); }
  const c = a.Connectors.AddNew("existing link", "Association"); c.SupplierID = b.ElementID; c.Update();
  const t = c.TaggedValues.AddNew("engram_id", "r-alpha-bravo"); t.Update();
  const d = pkg.Diagrams.AddNew("Existing diagram", "Logical"); d.Update();
  for (const el of [a, b]) { const o = d.DiagramObjects.AddNew("l=10;r=110;t=10;b=60;", ""); o.ElementID = el.ElementID; o.Update(); }
  return pkg;
}
