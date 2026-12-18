import { canonicalBytes, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { invalid, missing, refuse } from "../check-internal.js";
import type { PivotDocument } from "../contract-fields.js";
import type { CodecDiagnostic, DiagramInput, Refused } from "../port.js";
import { rankedOccurrence, rankTable } from "../ranks.js";
import { readRanks } from "../request-rank.js";
import type { Diagram, Placed, Size, Style } from "./contracts.js";
import { own } from "./own.js";
import type { Project } from "./read-custom.js";
import type { ThemePin, ThemeRegistry } from "./theme-profile.js";
import { resolveTheme, type ResolvedTheme } from "./tokens.js";

type Claim = Readonly<{
  path: string; group: keyof ResolvedTheme["references"]; role: string; kind: "token" | "value"; value: string;
}>;

// The injected reader owns the shapes pin, conformance, occurrences, endpoints and side checks.
// Claims are normalized evidence from that reader, never fields added to the wire format.
export type ReadVariantShapes = (shapes: unknown, pivot: PivotDocument, frame: string) => Refused | Readonly<{
  status: "ok"; placement: Omit<Placed, "pivot">; themePin?: ThemePin; claims?: readonly Claim[];
}>;

export type DeckAdapter = Readonly<{
  style: Style | Refused;
  variant: (input: DiagramInput) => Diagram | Refused;
}>;

function agrees({ group, role, kind, value }: Claim, { references, style }: ResolvedTheme) {
  const { colours, majorFont, minorFont } = style.theme;
  const values = { colours, layers: style.layerColours, fonts: { majorFont, minorFont } };
  const expected = kind === "token" ? references[group] : values[group];
  return own<string>(expected, role) === value;
}

function section(project: Project, read: ReadVariantShapes, theme: ResolvedTheme, input: DiagramInput): Diagram | Refused {
  const shapes = Object.getOwnPropertyDescriptor(input, "shapes")?.value;
  if (shapes === undefined) return refuse([missing("shapes", "a PPTX variant needs shapes")]);
  const bytes = tryCanonicalBytes(input.envelope);
  if (bytes === null) return refuse([invalid("envelope", "expected a JSON envelope")]);
  const envelope = JSON.parse(bytes);
  const projected = project(envelope);
  if (projected.status === "refused") return projected;
  const { pivot } = projected;
  const ranks = rankTable(input.ranks);
  if (ranks.status === "refused") return ranks;
  const diagnostics: CodecDiagnostic[] = [];
  readRanks(input.ranks, "ranks", diagnostics);
  if (diagnostics.length) return refuse(diagnostics);

  const result = read(shapes, pivot, input.frame);
  if (result.status === "refused") return result;
  const { frame, viewId, geometry, scene, sides, erd } = result.placement;
  if (frame !== input.frame) return refuse([{
    kind: "refused", code: "codec-frame-unsupported", path: "frame", message: "variant lacks the requested frame",
  }]);
  const view = pivot.views.find(v => v.view === viewId);
  if (!view) return refuse([invalid("shapes.viewId", "variant does not match the projected view")]);
  if (geometry.view !== viewId) return refuse([invalid("shapes.geometry.view", "geometry belongs to another view")]);
  for (const draw of [...view.nodes, ...view.edges]) {
    const recordRef = "entity" in draw ? draw.entity : draw.relation;
    const address = rankedOccurrence(ranks.table, { viewId, recordRef });
    if (address.status === "refused") return address;
  }
  if (result.themePin !== undefined && tryCanonicalBytes(result.themePin) !== canonicalBytes(theme.pin)) {
    return refuse([invalid("shapes.themePin", "section disagrees with the selected theme")]);
  }
  for (const claim of result.claims ?? []) {
    if (!agrees(claim, theme)) return refuse([invalid(claim.path, "section disagrees with the selected role")]);
  }
  return {
    pivot, frame, viewId, geometry, scene, sides, ...(erd && { erd }), ranks: input.ranks,
    source: {
      commitOid: pivot.source.entry, label: view.name, kind: view.kind,
      semantic: canonicalBytes(envelope.semanticSubgraph), view: canonicalBytes(envelope.viewDocument),
    },
  };
}

export function makeDeckAdapter(
  project: Project, readVariantShapes: ReadVariantShapes, registry: ThemeRegistry,
  themePin: unknown, sizeEMU: Size, locale: Style["locale"],
): DeckAdapter {
  const theme = resolveTheme(registry, themePin, sizeEMU, locale);
  if ("status" in theme) return Object.freeze({ style: theme, variant: () => theme });
  const variant = (input: DiagramInput) => section(project, readVariantShapes, theme, input);
  return Object.freeze({ style: theme.style, variant });
}
