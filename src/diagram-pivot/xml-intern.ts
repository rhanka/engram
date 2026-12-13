// Internal: one integer id per distinct namespace URI in one document.
// Deduplication of expanded attribute names compares (id, local name), so no key
// carries the URI: the work stays linear in the lexical names whatever the URI
// length, and the table holds one entry per URI rather than one per attribute.
export class XmlNameTable {
  private readonly ids = new Map<string, number>();
  private count = 0;

  /** The id of a URI; `null` (no namespace) is -1 and takes no entry. */
  idOf(namespaceURI: string | null): number {
    if (namespaceURI === null) return -1;
    const known = this.ids.get(namespaceURI);
    if (known !== undefined) return known;
    const id = this.count++;
    this.ids.set(namespaceURI, id);
    return id;
  }

  /** The number of distinct URIs interned so far. */
  get size(): number {
    return this.count;
  }
}
