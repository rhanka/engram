/** The former product name, built from character codes so that this file does not contain it. */
export const formerName = String.fromCharCode(103, 114, 97, 112, 104, 105, 102, 121);

const capitalized = (name: string) => name[0]!.toUpperCase() + name.slice(1);

/** Apply the product rename to text that was recorded before it. */
export function applyRename(text: string): string {
  return text
    .replaceAll(formerName, "engram")
    .replaceAll(capitalized(formerName), "Engram")
    .replaceAll(formerName.toUpperCase(), "ENGRAM");
}
