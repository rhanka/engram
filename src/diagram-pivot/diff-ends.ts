// engram.diagram-change-list/0.2.0 — the ends of a connector (P5).
// Design: r4 §4 (`reconnected` and `detached` carry a role), r5 §4 (`reconnected`
// holds end keys), ERRATUM-r5.1 B3 (a key addresses one occurrence). The
// baseline's glued end comes from the view document, the observed one from the
// object the file glued it to. An end glued to an object that draws no record
// has no key: the caller reports the connector `unsupported` rather than hand
// this module a key to invent.
import type { Change } from "./port-change.js";
import type { ObservedEnd } from "./observation.js";

export interface EndBaseline {
  readonly role: string;
  readonly key: string;
}

export interface EndsInput {
  readonly sectionId: string;
  /** The connector's occurrence key, the header of every change here. */
  readonly key: string;
  readonly ref: string;
  readonly ends: readonly ObservedEnd[];
  readonly before: readonly EndBaseline[];
  /** The occurrence key of the object a foreign id names, when it draws one. */
  readonly keyOf: (foreignId: string) => string | undefined;
}

export interface EndsResult {
  readonly changes: readonly Change[];
  /** A reported end names an object with no key: the connector is unsupported. */
  readonly unresolved: boolean;
}

/** The end changes of one connector: only the roles the file reports. */
export function endChanges(input: EndsInput): EndsResult {
  const before = new Map(input.before.map((end) => [end.role, end.key] as const));
  const changes: Change[] = [];
  let unresolved = false;
  for (const end of input.ends) {
    const was = before.get(end.role);
    if (end.foreignId === null) {
      if (was !== undefined) {
        changes.push({ sectionId: input.sectionId, key: input.key, kind: "detached", ref: input.ref, role: end.role, before: was });
      }
      continue;
    }
    const now = input.keyOf(end.foreignId);
    if (now === undefined) {
      unresolved = true;
      continue;
    }
    if (was !== undefined && was !== now) {
      changes.push({
        sectionId: input.sectionId, key: input.key, kind: "reconnected",
        ref: input.ref, role: end.role, before: was, after: now,
      });
    }
  }
  return { changes, unresolved };
}
