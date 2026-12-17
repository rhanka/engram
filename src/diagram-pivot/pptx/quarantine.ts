import type { CarrierViewDocument } from "../carrier-projection.js";
import { rankZeroKey } from "../diff-facts.js";
import { localKey } from "../diff-repeats.js";
import { compareCodePoints } from "../order.js";
import type { CodecDiagnostic } from "../port.js";
import type { SectionRead, SectionRecord } from "./contracts.js";
import { uncertain } from "./read-custom.js";
import type { Shape } from "./read-shapes.js";

/** Only primaries participate. Missing evidence and contradictory evidence have distinct verdicts. */
export function identityCheck(record: SectionRecord, shapes: readonly Shape[]) {
  const diagnostics: CodecDiagnostic[] = [];
  const seeds = new Set<string>();
  const { carrier, ids, slideId } = record;
  const owners = new Map(carrier.ledger.map(row => [row.foreignId, row.key]));
  const refs = new Map(carrier.ledger.map(row => [row.recordRef, row.key]));
  function matchesTag({ tags, binding, foreignId, slideId: actualSlide }: Shape, ref?: string) {
    if (!tags) return true;
    if (!ref) return false;
    if (Object.hasOwn(ids.primary, tags.KEY)) {
      // Copies keep the original primary's tag even on a fresh local ID.
      return tags.FOREIGN_ID === slideId + ":" + ids.primary[tags.KEY] && refs.get(ref) === tags.KEY;
    }
    // A new shape must identify itself. The diff distinguishes undrawn refs from unknown ones.
    return !binding && actualSlide === slideId && tags.FOREIGN_ID === foreignId
      && tags.KEY === rankZeroKey(carrier.viewId, ref);
  }
  for (const shape of shapes) {
    const { tags, binding, markers, foreignId } = shape;
    const { name, alt } = markers;
    const ref = tags?.ENTITY ?? tags?.RELATION;
    const occurrence = tags?.OCCURRENCE;
    const claims = [
      tags?.KEY, binding?.key, name, alt, tags && owners.get(tags.FOREIGN_ID), ref && refs.get(ref),
      occurrence && Object.hasOwn(ids.keyOf, occurrence) ? ids.keyOf[occurrence] : undefined,
    ];
    const keys = new Set(claims.filter((key): key is string => !!key));
    if (keys.size > 1 || !matchesTag(shape, ref)) {
      for (const key of keys) seeds.add(key);
      seeds.add(localKey(foreignId));
      if (tags) seeds.add(localKey(tags.FOREIGN_ID));
      diagnostics.push({
        kind: "changed", code: "codec-carrier-conflict", path: foreignId,
        message: "primary shape identity disagrees with another marker or binding",
      });
    } else if (!tags && keys.size && (!binding || !name || !alt)) {
      return uncertain(foreignId, "insufficient primary identity evidence", "codec-binding-missing");
    }
  }
  return { status: "ok" as const, diagnostics, quarantined: [...seeds] };
}

/** Aliases are equivalent. Glue and parent links carry conflicts only towards dependents. */
export function extendQuarantine(sections: readonly SectionRead[], seeds: readonly string[], shapes: readonly Shape[] = []) {
  const blocked = new Set(seeds);
  if (!blocked.size) return blocked;
  const links = new Map<string, string[]>();
  function link(from: string, to: string) {
    const targets = links.get(from);
    if (targets) targets.push(to);
    else links.set(from, [to]);
  }
  function alias(key: string, foreignId: string) {
    link(key, localKey(foreignId));
    link(localKey(foreignId), key);
  }
  for (const { role, key, foreignId, binding } of shapes) {
    if (role === "primary" && key && key !== binding?.key) alias(key, foreignId);
  }
  const bare = (address: string) => address.slice("occurrence:".length);
  for (const { section, observation } of sections) {
    const { carrier, parents } = section;
    for (const row of carrier.ledger) alias(row.key, row.foreignId);
    for (const [child, parent] of Object.entries(parents ?? {})) link(parent, child);
    // readCustom already checked this compact view against the reprojection.
    const view: CarrierViewDocument = JSON.parse(carrier.view);
    for (const edge of view.edges ?? []) {
      for (const end of edge.ends) link(bare(end.occurrence), bare(edge.occurrence));
    }
    for (const { foreignId, tag, ends, parent } of observation.objects) {
      const actual = localKey(foreignId);
      if (tag && tag !== foreignId) alias(localKey(tag), foreignId);
      if (parent) link(localKey(parent), actual);
      for (const end of ends ?? []) if (end.foreignId) link(localKey(end.foreignId), actual);
    }
  }
  // Set iteration visits each newly reached address once, including through cycles of copies.
  for (const key of blocked) for (const target of links.get(key) ?? []) blocked.add(target);
  return blocked;
}

export function excludeQuarantine(sections: readonly SectionRead[], shapes: readonly Shape[]) {
  const blocked = extendQuarantine(sections, sections.flatMap(s => s.quarantined), shapes);
  if (!blocked.size) return sections;
  const byForeignId = new Map<string, string>();
  for (const { role, key, foreignId } of shapes) {
    if (role === "primary" && key && blocked.has(key)) byForeignId.set(foreignId, key);
  }
  return sections.map(item => {
    const { observation, section } = item;
    const keys = new Set(item.quarantined);
    for (const { key, foreignId } of section.carrier.ledger) {
      if (blocked.has(key)) keys.add(key).add(localKey(foreignId));
    }
    const objects = observation.objects.filter(({ foreignId }) => {
      const actual = localKey(foreignId);
      if (!blocked.has(actual)) return true;
      keys.add(actual);
      const key = byForeignId.get(foreignId);
      if (key) keys.add(key);
      return false;
    });
    return { ...item, quarantined: [...keys].sort(compareCodePoints), observation: { ...observation, objects } };
  });
}
