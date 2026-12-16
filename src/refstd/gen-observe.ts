import type { CodecOptions, MessageElement, MessageValue } from "./codec-types.js";
import { observeContent } from "./gen-match.js";
import { NIL } from "./codec-names.js";
import { modelOf, type GrammarAnalysis } from "./gen-grammar.js";

function observeEnum(typePath: string, enumValues: readonly string[], raw: MessageValue, obs: Set<string>): void {
  if (!enumValues.length) return;
  const idx = enumValues.indexOf(typeof raw === "string" ? raw : raw.qname);
  if (idx >= 0) {
    obs.add(`enum:${typePath}/#${idx + 1}`);
    obs.add(`record:${typePath}/#${idx + 1}`);
  }
}

export function observeTree(tree: MessageElement, g: GrammarAnalysis, codec: CodecOptions, bound: number): Set<string> {
  const obs = new Set<string>();
  const byPath = new Map(codec.records.map((r) => [r.path, r]));

  function visit(el: MessageElement): void {
    obs.add(`record:${el.path}`);
    const rec = byPath.get(el.path);
    if (rec?.kind !== "element") return;
    const model = modelOf(g.models, rec.type);
    if (g.models.has(rec.type)) obs.add(`record:${rec.type}`);
    const attrMap = new Map(el.attributes.map((a) => [a.name, a.value]));
    for (const a of model.attributes) {
      if (a.use === "prohibited") {
        if (!attrMap.has(a.name)) obs.add(`record:${a.path}`);
        continue;
      }
      if (attrMap.has(a.name)) {
        obs.add(`record:${a.path}`);
        obs.add(`attr-present:${a.path}`);
        const am = modelOf(g.models, a.type);
        if (g.models.has(a.type)) obs.add(`record:${a.type}`);
        observeEnum(a.type, am.enumValues, attrMap.get(a.name)!, obs);
      } else if (a.use === "optional") {
        obs.add(`attr-absent:${a.path}`);
      }
    }
    const childElems = el.children.filter((c): c is MessageElement => typeof c === "object" && "path" in c);
    if (model.root) {
      const nilled = attrMap.get(NIL);
      if (typeof nilled !== "string" || !/^[\t\n\r ]*(?:true|1)[\t\n\r ]*$/.test(nilled)) {
        observeContent(model.root, childElems.map((c) => c.path), bound, obs);
      }
      for (const child of childElems) visit(child);
    } else if (el.children.length === 1) {
      observeEnum(rec.type, model.enumValues, el.children[0] as MessageValue, obs);
    }
  }

  visit(tree);
  return obs;
}
