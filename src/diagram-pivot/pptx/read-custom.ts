import { canonicalBytes, digestOfPreimage, parseCanonicalJsonObject } from "../../ontology-guardian/canonical.js";
import { verifyCarrier } from "../carrier-verify.js";
import { isRecord } from "../check-internal.js";
import type { PivotDocument } from "../contract-fields.js";
import { readFacts } from "../diff-facts.js";
import type { LedgerEntry } from "../ledger.js";
import { compareCodePoints } from "../order.js";
import { APPROXIMATION_KINDS, type CodecDiagnostic, type Refused } from "../port.js";
import { readRanks } from "../request-rank.js";
import { originalEnvelope } from "./baseline.js";
import { preparePools } from "./bindings.js";
import { compact } from "./compact.js";
import type { PartGraph, SectionRecord } from "./contracts.js";
import { CUSTOM_NAMESPACE, PPTX_FORMAT } from "./custom-part.js";
import { named } from "./read-rels.js";
import { shapeOwners } from "./shape-ids.js";
import { fromEMU, sceneTransform } from "./transform.js";
import { R } from "./xml.js";

/** The host supplies toPivot. Its legacy migration mapper is outside the codec dependency boundary. */
export type Project = (envelope: unknown) => { readonly status: "ok"; readonly pivot: PivotDocument } | Refused;

type UnverifiedCode = Extract<CodecDiagnostic, { kind: "unverified" }>["code"];
export function uncertain(path: string, message: string, code: UnverifiedCode = "codec-carrier-mismatch") {
  return { status: "unverified" as const, diagnostics: [{ kind: "unverified" as const, path, message, code }] };
}

function coverage(record: SectionRecord, reserved: Set<string>): boolean {
  const { carrier, ids, slideId, writtenEMU, styles, approximations } = record;
  const { ledger, tuples } = carrier;
  const read = readFacts(carrier, ledger);
  if (read.status !== "ok" || ledger.length !== tuples.length || read.facts.bound.size !== tuples.length) return false;
  const { drawn, bound, zones } = read.facts;
  const zoneIds = new Set(zones.map(z => z.zone));
  const groups = [ids.primary, ids.edgeLabels, ids.zones, ...Object.values(ids.erdRows), ...Object.values(ids.erdMarkers)];
  if (![...groups, ids.keyOf, ids.erdRows, ids.erdMarkers, styles, approximations, writtenEMU].every(isRecord)) return false;
  const owners = shapeOwners(ids);
  if (groups.reduce((n, group) => n + Object.keys(group).length, 0) !== owners.size) return false;
  for (const [id, { key, role }] of owners) {
    const foreignId = slideId + ":" + id;
    if (!Number.isInteger(id) || id < 2 || id > 0xffffffff || reserved.has(foreignId)) return false;
    reserved.add(foreignId);
    if (role === "zone" ? !zoneIds.has(key) : !drawn.has(key)) return false;
    if (role === "erd-row" && drawn.get(key)?.ends.length) return false;
    if (role === "erd-marker" && !drawn.get(key)?.ends.length) return false;
  }
  if (Object.keys(ids.zones).length !== zones.length || Object.keys(ids.primary).length !== tuples.length
    || Object.keys(writtenEMU).length !== tuples.length || Object.keys(styles).some(k => !drawn.has(k))) return false;
  for (const [key, { ends }] of drawn) {
    if (bound.get(key) !== slideId + ":" + ids.primary[key] || typeof styles[key] !== "string") return false;
    const edge = ends.length > 0;
    const written = writtenEMU[key];
    if (!written || edge !== ("waypoints" in written) || edge !== Object.hasOwn(ids.edgeLabels, key)) return false;
    if ("waypoints" in written && (written.waypoints.length !== 2 || "box" in written
      || written.waypoints.some(point => !Array.isArray(point) || point.length !== 2))) return false;
  }
  return Object.entries(approximations).every(([key, list]) => drawn.has(key) && Array.isArray(list)
    && list.every(kind => APPROXIMATION_KINDS.includes(kind)));
}

function checkRecord(record: SectionRecord, reserved: Set<string>, toPivot: Project) {
  const { original, carrier, sectionId, slot, scene, ids, inverse, forward, writtenEMU } = record;
  const verified = verifyCarrier(carrier);
  if (verified.status !== "ok") return verified;
  if (!carrier.ledger || !carrier.placements) return uncertain(sectionId, "missing ledger or placements", "codec-binding-missing");
  const { viewId, ranks } = carrier;
  const diagnostics: CodecDiagnostic[] = [];
  readRanks(ranks, "carrier.ranks", diagnostics);
  if (diagnostics.length || carrier.codec !== "pptx" || slot.kind !== "diagram" || carrier.frame !== slot.frame
    || sectionId !== slot.sectionId || sectionId !== original.sectionId || viewId !== original.viewId
    || carrier.documentDigest !== original.documentDigest || carrier.projectionDigest !== original.projectionDigest) {
    return uncertain(sectionId, "section identity, ranks, frame or pins disagree");
  }
  const source = originalEnvelope(original, record.context, ranks);
  if (source.status !== "ok" || canonicalBytes(source.original) !== canonicalBytes(original)) {
    return uncertain(sectionId, "invalid original texts or hashes");
  }
  const projection = toPivot(source.envelope);
  if (projection.status !== "ok") return uncertain(sectionId, "cannot project original texts");
  const compacted = compact(projection.pivot, viewId, ranks, ids.keyOf);
  if (compacted.status !== "ok" || canonicalBytes(compacted.semanticSubgraph) !== carrier.semantic
    || canonicalBytes(compacted.viewDocument) !== carrier.view
    || canonicalBytes(compacted.parents) !== canonicalBytes(record.parents)
    || canonicalBytes(compacted.tuples) !== canonicalBytes(carrier.tuples)) {
    return uncertain(sectionId, "compact projection disagrees with original");
  }
  if (!coverage(record, reserved)) return uncertain(sectionId, "incomplete primary bindings", "codec-binding-missing");
  if (![scene.x, scene.y, slot.boxEMU.x, slot.boxEMU.y].every(Number.isFinite)) {
    return uncertain(sectionId, "invalid scene or slot origin");
  }
  const transform = sceneTransform(scene, slot.boxEMU);
  if (transform.status !== "ok" ||
    canonicalBytes([forward, inverse]) !== canonicalBytes([transform.forward, transform.inverse])) {
    return uncertain(sectionId, "scene and slot disagree with sealed transforms");
  }
  const restored = fromEMU(inverse, writtenEMU);
  if (restored.status !== "ok" || canonicalBytes(restored.placements) !== canonicalBytes(carrier.placements)) {
    return uncertain(sectionId, "inverted EMUs disagree with carrier placements");
  }
  return undefined;
}

export function readCustom(graph: PartGraph, toPivot: Project) {
  const links = graph.relationships.get(graph.presentation);
  const roots = [...links?.values() ?? []].filter(link => link.type === R + "/customXml")
    .map(link => graph.parts.get(link.target)?.root).filter(root => root && named(root, CUSTOM_NAMESPACE, "deck"));
  if (!roots.length) return uncertain("customXml", "missing linked deck", "codec-carrier-missing");
  const bad = () => uncertain("customXml", "invalid deck seal or records");
  const root = roots[0]!;
  if (roots.length !== 1 || root.children.some(c => typeof c !== "string")) return bad();
  const parsed = parseCanonicalJsonObject(root.children.join(""));
  if (!parsed.ok || !isRecord(parsed.value.body)) return bad();
  const { body, digest } = parsed.value;
  if (body.format !== PPTX_FORMAT || !Array.isArray(body.records)
    || !Array.isArray(body.retired) || Object.keys(body).length !== 3 || Object.keys(parsed.value).length !== 2) return bad();
  // Nested record fields are untrusted until every cross-check succeeds.
  try {
    if (digestOfPreimage(body) !== digest) return bad();
    const records: SectionRecord[] = body.records, retired: LedgerEntry[] = body.retired;
    const reserved = new Set(retired.map(row => row.foreignId));
    const slides = new Set(graph.slides.map(s => s.id));
    const keys = new Map<number, string>(), ids = new Map<string, number>();
    for (const [i, record] of records.entries()) {
      if (!slides.has(record.slideId) || !record.sectionId.trim()
        || (i && compareCodePoints(records[i - 1]!.sectionId, record.sectionId) >= 0)) return bad();
      const { slideId, slideKey } = record;
      if (!slideKey.trim() || (keys.has(slideId) && keys.get(slideId) !== slideKey)
        || (ids.has(slideKey) && ids.get(slideKey) !== slideId)) return bad();
      keys.set(slideId, slideKey);
      ids.set(slideKey, slideId);
      const failure = checkRecord(record, reserved, toPivot);
      if (failure) return failure;
    }
    const merged = preparePools([...records.flatMap(r => r.carrier.ledger), ...retired]);
    if (merged.status !== "ok" || retired.some((row, i) => !row.retired
      || (i && compareCodePoints(retired[i - 1]!.foreignId, row.foreignId) >= 0))) return bad();
    return { status: "ok" as const, records, retired };
  } catch {
    return bad();
  }
}
