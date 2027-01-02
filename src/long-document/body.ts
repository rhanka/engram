import type { Block, Figure, Part, Reference, Table } from "./schema.js";

export type Ref = Omit<Reference, "mots"> & { mots?: string };
export type Issue = (id: string, code: string, message: string) => void;

export interface Passage {
  id: string;
  part: string;
  kind: string;
  text: string;
  traceText?: string;
  number?: string | null;
  level?: number;
  parent?: string;
  inherits?: boolean;
  references?: Ref[];
  cells?: Map<string, string>;
}

export function derivedToken(text: string): string {
  return text.normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const markup = /<\/?[A-Za-z][^<>]*>|<!--|&(?:[a-z]+|#\d+|#x[\da-f]+);|\*{1,3}\S[^*\n]*?\*{1,3}|(?:^|\s)_{1,3}\S[^_\n]*?_{1,3}(?=\W|$)|`|!?\[[^\]]+\]\s*[([]|\[\^[^\]]+\]|~~[^~]+~~|(?:^|\n)\s*(?:#{1,6}\s|>\s|[-*+]\s)/iu;
const presentation = /(?:\b(?:m|cm|mm|km)[23]\b|\b(?:CO2|H2O)\b|\b(?:p\.|pages?)\s*\d+|\b\d+(?:[.,]\d+)?\s*(?:px|pt|em|rem)\b|#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\s*\(|\\(?:\(|\[|frac\b|sum\b)|\$[^$\n]+\$|[\p{L}\d]\s*[=^]\s*[\p{L}\d]|\b(?:red|blue|green|yellow|rouge|bleu[e]?|vert[e]?|jaune)\s+(?:box|card|text|row|column|frame)\b|\b(?:boîte|case|carte|texte|ligne|colonne|cadre)\s+(?:rouge|bleue?|verte?|jaune)\b|(?:^|\s)(?:note|n\.)\s*\d+\b)/iu;

export const figureLabel = /^\s*figure\s+(\d+(?:\.\d+)*[a-z]?)\s*[–—-]\s*/iu;
const nonordinarySpace = /(?! )\p{Zs}/u;

function plain(text: string, id: string, issue: Issue): void {
  if (nonordinarySpace.test(text)) issue(id, "text.space", "Body text must use ordinary spaces");
  if (markup.test(text)) issue(id, "text.markup", "Body text contains markup or a note marker");
  if (presentation.test(text)) issue(id, "text.presentation", "Body text contains a formula, typographic shorthand or layout instruction");
}

const lineText = (value: string | string[]) => typeof value === "string" ? value : value.join(" ");
const numbered = (number: string | null, text: string) => [number, text].filter(Boolean).join(" ");

function checkTable(table: Table, issue: Issue): void {
  const keys = new Set<string>();
  for (const [index, column] of table.colonnes.entries()) {
    const key = column.cle;
    if (!/^[a-z0-9-]{1,32}$/.test(key) || keys.has(key)) {
      issue(table.id, "table.key", "Column keys must have the required form and be unique");
    }
    const title = derivedToken(column.titre);
    const compact = key.replaceAll("-", "");
    if (compact === title.replaceAll("-", "") || /^(?:(?:col(?:onne|umn)?)[-]?)?\d+$/.test(key)
      || key === `col-${index + 1}` || key === `c${index + 1}`) {
      issue(table.id, "table.derived-key", "Column key appears derived from its title or position");
    }
    keys.add(key);
    plain(column.titre, table.id, issue);
  }
  if (new Set(table.nomLigne).size !== table.nomLigne.length || table.nomLigne.some((key) => !keys.has(key))) {
    issue(table.id, "table.name-columns", "Row names must use distinct declared column keys");
  }
  const names = new Set<string>();
  for (const row of table.lignes) {
    const cells = new Map(Object.entries(row.cellules).map(([key, value]) => [key, lineText(value)]));
    for (const [key, value] of cells) {
      if (!keys.has(key)) issue(row.id, "table.cell", "Cell uses an undeclared key");
      plain(value, row.id, issue);
    }
    if (Object.keys(row.objetsCellules ?? {}).some((key) => !cells.has(key))) {
      issue(row.id, "table.cell-objects", "Cell object links must use a cell of this row");
    }
    const pieces = table.nomLigne.map((key) => cells.get(key)?.trim().replace(/\s+/gu, " "));
    const name = JSON.stringify(pieces);
    if (pieces.some((piece) => !piece)) issue(row.id, "table.row-name", "Row has no complete name");
    else if (names.has(name)) issue(row.id, "table.row-name", "Row name is repeated");
    names.add(name);
  }
}

function checkFigure(figure: Figure, issue: Issue): void {
  const cards = figure.boites.filter((box) => box.forme !== "cadre");
  const frames = figure.boites.filter((box) => box.forme === "cadre");
  const byId = new Map(figure.boites.map((box) => [box.id, box]));
  const positions = new Set<string>();
  const children = new Map<string, typeof cards>();
  const order = new Map(figure.boites.map((box, index) => [box.id, index]));
  const oversized = cards.length > 16 || cards.some((card) => card.ligne >= 4 || card.colonne >= 4);
  if (oversized && !figure.grande) issue(figure.id, "figure.size", "Figure exceeds four columns, four rows or sixteen cards");
  if (!oversized && figure.grande) issue(figure.id, "figure.redundant-grande", "Figure is within the size limits");
  for (const card of cards) {
    const position = `${card.colonne},${card.ligne}`;
    if (positions.has(position)) issue(card.id, "figure.position", "Two cards share a position");
    positions.add(position);
    if (card.parent === null) continue;
    if (byId.get(card.parent)?.forme !== "cadre") issue(card.id, "figure.parent", "Card parent must be a frame in this figure");
    const group = children.get(card.parent) ?? [];
    group.push(card);
    children.set(card.parent, group);
  }
  const bounds = frames.flatMap((frame) => {
    const group = children.get(frame.id) ?? [];
    if (group.length === 0) {
      issue(frame.id, "figure.frame", "Frame is empty");
      return [];
    }
    const frameIndex = order.get(frame.id)!;
    const left = Math.min(...group.map((box) => box.colonne));
    const right = Math.max(...group.map((box) => box.colonne));
    const top = Math.min(...group.map((box) => box.ligne));
    const bottom = Math.max(...group.map((box) => box.ligne));
    if (frame.parent !== null || frame.colonne !== left || frame.ligne !== top
      || group.some((box, index) => order.get(box.id) !== frameIndex + index + 1)) {
      issue(frame.id, "figure.frame", "Frame must immediately precede its cards and start at their minimum coordinates");
    }
    if (cards.some((card) => card.parent !== frame.id
      && card.colonne >= left && card.colonne <= right && card.ligne >= top && card.ligne <= bottom)) {
      issue(frame.id, "figure.frame", "Frame encloses a card that belongs outside it");
    }
    return [{ id: frame.id, left, right, top, bottom }];
  });
  for (const [index, frame] of bounds.entries()) {
    if (bounds.slice(0, index).some((other) => other.left <= frame.right && frame.left <= other.right
      && other.top <= frame.bottom && frame.top <= other.bottom)) {
      issue(frame.id, "figure.frame", "Frames overlap");
    }
  }
  for (const link of figure.liens) {
    if (!byId.has(link.de) || !byId.has(link.vers)) issue(link.id, "figure.endpoint", "Link endpoints must be inside the figure");
  }
}

export function indexPart(part: Part, issue: Issue): Passage[] {
  const passages: Passage[] = [];
  const add = (passage: Omit<Passage, "part">) => {
    passages.push({ part: part.id, ...passage });
    plain(passage.text, passage.id, issue);
  };
  add({ id: part.id, kind: "part", text: numbered(part.numero, part.titre), number: part.numero });
  function items(entries: Extract<Block, { type: "liste" }>["items"], parent: string): void {
    for (const item of entries) {
      add({ id: item.id, text: item.texte, kind: "item", parent, references: item.renvois });
      if (item.items) items(item.items, item.id);
    }
  }
  function blocks(entries: Block[], parent: string): void {
    for (const entry of entries) {
      const common = { id: entry.id, kind: entry.type, parent };
      switch (entry.type) {
        case "titre":
          add({ ...common, text: numbered(entry.numero, entry.texte), number: entry.numero, level: entry.niveau });
          break;
        case "paragraphe":
          add({ ...common, text: entry.texte, references: entry.renvois });
          break;
        case "liste":
          add({ ...common, text: "" });
          items(entry.items, entry.id);
          break;
        case "tableau":
          checkTable(entry, issue);
          add({ ...common, text: entry.titre, traceText: entry.colonnes.map(({ titre }) => titre).join(" | "), references: entry.renvois });
          for (const row of entry.lignes) {
            const cells = new Map(Object.entries(row.cellules).map(([key, value]) => [key, lineText(value)]));
            const text = entry.colonnes.map(({ cle }) => cells.get(cle) ?? "").join(" | ");
            passages.push({ id: row.id, part: part.id, kind: "row", text, cells, parent: entry.id, inherits: true, references: row.renvois });
          }
          break;
        case "figure":
          checkFigure(entry, issue);
          if (figureLabel.test(entry.legende)) issue(entry.id, "figure.caption-label", "Caption must omit the generated figure label");
          add({ ...common, text: entry.legende, number: entry.numero, references: entry.renvois });
          plain(entry.question, entry.id, issue);
          plain(entry.lecture, entry.id, issue);
          for (const box of entry.boites) {
            add({ id: box.id, kind: "card", text: box.mots, parent: entry.id, inherits: true, references: box.renvois });
          }
          for (const link of entry.liens) {
            plain(link.mot ?? "", link.id, issue);
            add({ id: link.id, kind: "link", text: "", parent: entry.id, inherits: true });
          }
          break;
        case "encadre":
          add({ ...common, text: entry.titre });
          blocks(entry.corps, entry.id);
          break;
      }
    }
  }
  blocks(part.corps, part.id);
  return passages;
}

export function checkLargeFigures(blocks: Block[], traces: ReadonlyMap<string, { etat: string }>, issue: Issue): void {
  for (const block of blocks) {
    if (block.type === "encadre") checkLargeFigures(block.corps, traces, issue);
    if (block.type !== "figure" || !block.grande) continue;
    const state = traces.get(block.id)?.etat;
    if (state === "ajouté" || state === "remplacé") {
      issue(block.id, "figure.new-grande", "New or replacement figures cannot use grande");
    }
  }
}
