// Synthetic wire values only. No reader, test runner or registry dependencies.
export const pin = {
  id: "sent-tech.light", version: "0.1.0",
  contentDigest: "2763f4b3d25623cfbd4c3e7b597c5cbde9832d4f7c9b01b30340dcbfdab13f86",
};
export const focus = {
  id: "focus-composition", version: 1,
  contentDigest: "sha256:6d31c008d7919f52383456f03ab8770f79daa2a5c215a9378522d3cc4871f4a4",
} as const;
export const block = { kind: "diagram", sectionId: "A", frame: "slide-16:9" } as const;
export const page = { id: "one", role: "diagram", blocks: [block] } as const;
export const bare = { envelope: {}, frame: "slide-16:9", ranks: [] };
export const diagram = { ...bare, shapes: { opaque: true } };
export const deck = {
  codec: "pptx", diagrams: { A: diagram }, themePin: pin, composition: { pages: [page] },
  compositionPin: focus, locale: "fr",
} as const;
export const unknownDeck = { ...deck, themePin: { ...pin, id: "Sent-tech.light" } };

const title = { id: "title", role: "title", blocks: [
  { kind: "heading", sectionId: "A", text: "Décision" },
  { kind: "paragraph", sectionId: "intro", runs: [
    { kind: "plain", text: "Voir " }, { kind: "link", text: "le plan", href: "https://example.org/plan" },
  ] },
] } as const;
export const prose = { ...deck, diagrams: {}, composition: { pages: [title] } };
export const second = { ...page, id: "two", blocks: [{ ...block, sectionId: "B" }] } as const;
export const mixed = {
  ...deck, diagrams: { B: diagram, A: diagram },
  composition: { pages: [
    title, page, second,
    { id: "decision", role: "outcome", blocks: [
      { kind: "list", sectionId: "steps", items: ["Lire", "Signer"] },
      { kind: "table", sectionId: "cost", columns: ["Coût"], rows: [["10"]] },
    ] },
    { id: "sources", role: "references", blocks: [{ kind: "references", sectionId: "refs", citationRefs: ["R1"] }] },
  ] },
} as const;
