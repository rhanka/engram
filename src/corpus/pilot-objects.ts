import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

const sha1 = (bytes: Buffer) => createHash("sha1").update(bytes).digest();
export function gitObjectId(type: "blob" | "tree" | "commit", bytes: Buffer): string {
  return sha1(Buffer.concat([Buffer.from(`${type} ${bytes.length}\0`), bytes])).toString("hex");
}
/** Build the membership of a derived view using a parentless Git commit and a single-file tree. */
export function prefixMembership(path: string, bytes: Buffer): { blob: string; tree: string; commit: string } {
  const blob = gitObjectId("blob", bytes);
  let tree = blob, mode = "100644";
  for (const part of path.split("/").reverse()) {
    tree = gitObjectId("tree", Buffer.concat([Buffer.from(`${mode} ${part}\0`), Buffer.from(tree, "hex")]));
    mode = "40000";
  }
  const who = "Engram Corpus <corpus@engram.invalid> 0 +0000";
  const commit = gitObjectId("commit", Buffer.from(`tree ${tree}\nauthor ${who}\ncommitter ${who}\n\nAuthorized source prefix\n`));
  return { blob, tree, commit };
}
function packHeader(size: number): Buffer {
  const header = [0x30 | (size & 0x0f)];
  for (let rest = Math.floor(size / 16); rest > 0; rest = Math.floor(rest / 128)) {
    header[header.length - 1]! |= 0x80;
    header.push(rest & 0x7f);
  }
  return Buffer.from(header);
}
/** Native Git pack v2, SHA-1 object format, complete undeltified blobs. */
export function pilotBlobPack(blobs: ReadonlyMap<string, Buffer>): Buffer {
  const head = Buffer.alloc(12);
  head.write("PACK");
  head.writeUInt32BE(2, 4);
  head.writeUInt32BE(blobs.size, 8);
  const objects = [...blobs.keys()].sort().flatMap((oid) => {
    const bytes = blobs.get(oid)!;
    if (gitObjectId("blob", bytes) !== oid) throw new Error(`blob pack: ${oid} does not match the retained bytes`);
    return [packHeader(bytes.length), deflateSync(bytes)];
  });
  const pack = Buffer.concat([head, ...objects]);
  return Buffer.concat([pack, sha1(pack)]);
}
