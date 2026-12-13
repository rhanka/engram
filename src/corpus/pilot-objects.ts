import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

const sha1 = (bytes: Buffer) => createHash("sha1").update(bytes).digest();
const typeCode = { commit: 1, tree: 2, blob: 3 } as const;
type ObjectType = keyof typeof typeCode;
export interface MembershipObject { type: "tree" | "commit"; bytes: Buffer; }
type PackObject = MembershipObject | { type: "blob"; bytes: Buffer };
export function gitObjectId(type: ObjectType, bytes: Buffer): string {
  return sha1(Buffer.concat([Buffer.from(`${type} ${bytes.length}\0`), bytes])).toString("hex");
}
/** Build the membership of a derived view using a parentless Git commit and a single-file tree. */
export function prefixMembership(path: string, bytes: Buffer, objects: Map<string, MembershipObject>): { blob: string; tree: string; commit: string } {
  const blob = gitObjectId("blob", bytes);
  const store = (type: MembershipObject["type"], bytes: Buffer): string => {
    const oid = gitObjectId(type, bytes);
    objects.set(oid, { type, bytes });
    return oid;
  };
  let tree = blob, mode = "100644";
  for (const part of path.split("/").reverse()) {
    tree = store("tree", Buffer.concat([Buffer.from(`${mode} ${part}\0`), Buffer.from(tree, "hex")]));
    mode = "40000";
  }
  const who = "Engram Corpus <corpus@engram.invalid> 0 +0000";
  const commit = store("commit", Buffer.from(`tree ${tree}\nauthor ${who}\ncommitter ${who}\n\nAuthorized source prefix\n`));
  return { blob, tree, commit };
}
function packHeader(type: ObjectType, size: number): Buffer {
  const header = [(typeCode[type] << 4) | (size & 0x0f)];
  for (let rest = Math.floor(size / 16); rest > 0; rest = Math.floor(rest / 128)) {
    header[header.length - 1]! |= 0x80;
    header.push(rest & 0x7f);
  }
  return Buffer.from(header);
}
/** Native Git pack v2, SHA-1 object format, complete undeltified objects. */
function packObjects(entries: [string, PackObject][]): Buffer {
  const head = Buffer.alloc(12);
  head.write("PACK");
  head.writeUInt32BE(2, 4);
  head.writeUInt32BE(entries.length, 8);
  const objects = entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).flatMap(([oid, { type, bytes }]) => {
    if (gitObjectId(type, bytes) !== oid) throw new Error(`object pack: ${oid} does not match the ${type} bytes`);
    return [packHeader(type, bytes.length), deflateSync(bytes)];
  });
  const pack = Buffer.concat([head, ...objects]);
  return Buffer.concat([pack, sha1(pack)]);
}
export function pilotBlobPack(blobs: ReadonlyMap<string, Buffer>): Buffer {
  return packObjects(Array.from(blobs, ([oid, bytes]) => [oid, { type: "blob", bytes }]));
}
export function pilotMembershipPack(objects: ReadonlyMap<string, MembershipObject>): Buffer {
  return packObjects([...objects]);
}
