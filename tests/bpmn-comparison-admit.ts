import { admitBpmnComparison, type Admission } from "../src/sheet-ontology/bpmn-comparison/index.js";
import { BINDING } from "./bpmn-comparison-tree.js";

export const admit = (tree: unknown, claim: { asIs?: string; toBe?: string } = {}): Admission =>
  admitBpmnComparison(tree as never, { ...BINDING, ...claim, matches: [] });
export const codes = (result: Admission): readonly string[] => result.diagnostics.map((d) => d.code);
export const only = (result: Admission): string => [...new Set(result.diagnostics.map((d) => d.code))].join(",");
