import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { extract } from "../src/extract.js";

/** The Fortran extractor handles option-like filenames without spawning a preprocessor. */
describe("Fortran extraction has no cpp/subprocess surface (F5)", () => {
  let dir: string;
  beforeEach(() => {
    dir = join(tmpdir(), `fortran-f5-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir, { recursive: true });
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("extracts a Fortran file whose name looks like a cpp option", async () => {
    // A filename an attacker could craft to be parsed as a `cpp` option if it
    // were ever passed unquoted to a preprocessor.
    const hostile = join(dir, "-I-etc-evil.f90");
    writeFileSync(
      hostile,
      [
        "module geometry",
        "contains",
        "  subroutine area(r)",
        "    real :: r",
        "  end subroutine area",
        "  function perimeter(r)",
        "    real :: r, perimeter",
        "  end function perimeter",
        "end module geometry",
      ].join("\n"),
    );

    const result = await extract([hostile]);
    const labels = result.nodes.map((n) => n.label);
    // Regex extractor must have read the file and produced its symbols.
    expect(labels).toContain("area()");
    expect(labels).toContain("perimeter()");
  });
});
