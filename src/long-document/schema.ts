import { z } from "zod";
import type { OntologyCitation } from "../types.js";

const literalText = z.string().refine((text) => text.trim().length > 0, "Expected nonempty text");
const words = literalText;
const id = words;
const ids = z.array(id);
const numberLabel = z.string().nullable();
const page = z.union([z.number().int(), words]);
const gridIndex = z.number().int().nonnegative();
const readers = z.enum(["public", "partenaire", "interne"]);
const objects = { objets: ids.optional() };
const reference = z.strictObject({ mots: literalText, vers: id, volume: id.optional(), colonne: words.optional() });
const references = { renvois: z.array(reference).optional() };
const identified = { id };
const passage = { ...identified, ...objects, ...references };
const listItemFields = z.strictObject({
  ...passage,
  texte: literalText,
});
type ListItem = z.infer<typeof listItemFields> & { items?: ListItem[] };
const listItem: z.ZodType<ListItem> = listItemFields.extend({
  get items() { return z.array(listItem).optional(); },
});
const cell = z.union([z.string(), z.array(z.string())]);
const row = z.strictObject({
  ...passage,
  cellules: z.record(z.string(), cell),
  objetsCellules: z.record(z.string(), ids).optional(),
});
const figureGenres = ["structure en couches", "vue en blocs", "réseau", "processus", "organisation"] as const;
const figureTypes = [
  "business-actor", "business-role", "business-process", "business-object",
  "application-service", "application-function", "application-component", "application-interface",
  "data-object", "artifact", "technology-service", "node", "device", "equipment",
  "facility", "communication-network", "path", "grouping", "requirement", "constraint",
] as const;
const relations = [
  "composition", "aggregation", "assignment", "realization", "serving", "access", "influence",
  "triggering", "flow", "association", "specialization",
] as const;

const box = z.strictObject({
  ...passage, mots: z.string(), forme: z.enum(["boîte", "élément", "étape", "cadre"]),
  type: z.enum(figureTypes), classe: words.optional(), colonne: gridIndex, ligne: gridIndex, parent: id.nullable(),
});
const link = z.strictObject({
  ...identified, de: id, vers: id, mot: literalText.nullable(), relation: z.enum(relations), pointe: z.boolean(),
});

const heading = z.strictObject({
  ...identified, ...objects, type: z.literal("titre"), niveau: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  numero: numberLabel, texte: literalText,
});
const paragraph = z.strictObject({ ...passage, type: z.literal("paragraphe"), texte: literalText });
const list = z.strictObject({ ...identified, ...objects, type: z.literal("liste"), ordonnee: z.boolean(), items: z.array(listItem) });
const table = z.strictObject({
  ...passage, type: z.literal("tableau"), titre: literalText, nomLigne: z.array(words).min(1),
  colonnes: z.array(z.strictObject({ cle: words, titre: literalText, alignement: words.optional() })).min(1),
  lignes: z.array(row), sansEnTete: z.boolean().optional(), sorte: z.literal("fiche").optional(),
});
const figure = z.strictObject({
  ...passage, type: z.literal("figure"), numero: numberLabel, legende: literalText, question: literalText,
  genre: z.enum(figureGenres), lecture: literalText, boites: z.array(box), liens: z.array(link), grande: z.boolean().optional(),
});
const insetFields = z.strictObject({
  ...identified, ...objects, type: z.literal("encadre"), sorte: z.enum(["note", "règle", "essai"]), titre: literalText,
});
const inset = insetFields.extend({
  get corps() { return z.array(block); },
});
export type Block = z.infer<typeof heading | typeof paragraph | typeof list | typeof table | typeof figure>
  | (z.infer<typeof insetFields> & { corps: Block[] });
const block: z.ZodType<Block> = z.discriminatedUnion("type", [heading, paragraph, list, table, figure, inset]);

const citation = z.strictObject({
  source_file: words, page: page.nullish(), section: words.nullish(),
  paragraph_id: id.optional(), quote: literalText, quoteSpan: z.tuple([gridIndex, gridIndex]).optional(),
  figure_id: id.optional(), docSha: words.optional(),
}) satisfies z.ZodType<Omit<OntologyCitation, "page" | "section">>;

const trace = z.strictObject({
  bloc: id, etat: z.enum(["gardé", "adapté", "remplacé", "ajouté", "retiré"]),
  origine: z.array(citation).optional(), raison: z.string().optional(),
  sources: ids.optional(), valeurs: ids.optional(), diffusion: readers.optional(),
  apres: id.optional(), dernierTexte: z.string().optional(),
});
const point = z.strictObject({
  ...identified, type: z.literal("point-ouvert"), bloc: id, texte: literalText, pourquoi: literalText,
  hypothese: literalText, quiRepond: literalText, diffusion: readers.optional(),
  etat: z.enum(["ouvert", "repondu"]),
  reponse: z.strictObject({ texte: literalText, date: words, source: id.optional() }).nullable(),
  portee: z.strictObject({ colonne: words.optional(), objets: ids.optional(), blocs: ids }),
  reprend: id.nullable().optional(),
  consequences: z.array(z.strictObject({ id: id.optional(), si: literalText, alors: literalText })).optional(),
  options: z.array(z.strictObject({ id, libelle: literalText, consequence: literalText })).optional(),
  recommandee: id.optional(),
  renvois: z.array(reference.omit({ colonne: true }).partial({ mots: true })).optional(),
});
export const partSchema = z.strictObject({
  ...identified, ...objects, genre: z.enum(["liminaire", "chapitre", "annexe"]), numero: numberLabel,
  titre: literalText, corps: z.array(block), trace: z.array(trace), points: z.array(point),
});
const volumeFormat = "document-long/0.1.0";
export const volumeSchema = z.strictObject({
  ...identified,
  format: z.literal(volumeFormat, {
    error: ({ input }) => input === "document-long/1"
      ? `Expected "${volumeFormat}". Set the manifest's "format" field to "${volumeFormat}" and rerun document check.`
      : undefined,
  }),
  prefixe: words, titre: literalText, sousTitre: z.string().optional(),
  reference: words, version: words, date: words, langue: words, statut: words,
  original: id.optional(), diffusion: readers,
  autresVolumes: z.array(z.strictObject({ ...identified, numero: page.nullable(), titre: literalText, reference: words })),
  parties: z.array(z.strictObject({ ...identified, fichier: words })),
  parcours: z.array(z.strictObject({ ...identified, titre: literalText, etapes: ids })),
});
export const sourcesSchema = z.strictObject({
  sources: z.array(z.strictObject({
    ...identified, genre: z.enum(["original", "public", "plan", "règle", "calcul", "mesure", "réunion"]),
    titre: literalText, editeur: words.optional(), edition: words.optional(), url: words.optional(), lu_le: words.optional(),
    fichier: words.optional(), pages: z.union([page, z.array(page)]).optional(),
    sha256: words.optional(), enonces: words.optional(), diffusion: readers,
  })),
});
export const valuesSchema = z.strictObject({
  valeurs: z.array(z.strictObject({
    ...identified, nom: literalText, texte: literalText, valeur: z.union([z.number(), z.string()]),
    unite: z.string(), condition: z.string().optional(), calcul: z.string().optional(), sources: ids,
  })),
});
export const statementSchema = z.object({
  ...identified, page: page.nullable().optional(), section: z.string().nullable().optional(), genre: words, mots: z.string(),
});

export type Part = z.infer<typeof partSchema>;
export type Volume = z.infer<typeof volumeSchema>;
export type Source = z.infer<typeof sourcesSchema>["sources"][number];
export type Statement = z.infer<typeof statementSchema>;
export type Figure = z.infer<typeof figure>;
export type Table = z.infer<typeof table>;
export type Trace = z.infer<typeof trace>;
export type Point = z.infer<typeof point>;
export type Reference = z.infer<typeof reference>;
export type Reader = z.infer<typeof readers>;
