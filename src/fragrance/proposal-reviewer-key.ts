import { createPrivateKey, type KeyObject } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

function insideRepository(path: string): boolean {
  let directory = dirname(path);
  for (;;) {
    if (existsSync(join(directory, ".git"))) return true;
    const parent = dirname(directory);
    if (parent === directory) return false;
    directory = parent;
  }
}

const pemHeader = Buffer.from("-----BEGIN PRIVATE KEY-----");

function openKey(path: string): number {
  try {
    return openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    throw new Error("could not open the private key file");
  }
}

export function readFragranceReviewerKey(path: string): KeyObject {
  let actualPath: string;
  try {
    actualPath = realpathSync(path);
  } catch {
    throw new Error("could not resolve the private key file");
  }
  if (insideRepository(actualPath) || insideRepository(resolve(path))) {
    throw new Error("the private key file must be outside the Git repository");
  }
  const fd = openKey(actualPath);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("the private key must be a regular file with one link");
    if ((stat.mode & 0o044) !== 0) throw new Error("the private key file is readable by group or others. Use chmod 600");
    const pem = readFileSync(fd);
    try {
      if (!pem.subarray(0, pemHeader.length).equals(pemHeader)) throw new Error();
      const key = createPrivateKey({ key: pem, format: "pem" });
      if (key.asymmetricKeyType !== "ed25519") throw new Error();
      return key;
    } catch {
      throw new Error("expected an unencrypted Ed25519 PKCS8 PEM private key");
    } finally {
      pem.fill(0);
    }
  } finally {
    closeSync(fd);
  }
}
