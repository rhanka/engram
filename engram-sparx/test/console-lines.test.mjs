// node --test scripts/sparx/test/console-lines.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("console one-liners of the procedures: no '^', short as written, and within the EA console line (about 600 characters) with a long Windows path", () => {
  const MAX = 600;
  // A long delivery path: 200 characters as typed (backslashes doubled, as the procedures ask) for every builder the
  // line names (the verify-only line may name two). A longer path may not fit: the procedures say to keep the folder short.
  const path = ("C:\\Users\\" + "u".repeat(40) + "\\" + "dossier-de-livraison\\".repeat(20)).slice(0, 200 - "\\delivery-set.js".length) + "\\delivery-set.js";
  assert.equal(path.length, 200);
  const sources = ["README.md", "tools/count.js"].map((f) => [f, readFileSync(new URL("../" + f, import.meta.url), "utf8")]);
  // As written, with the short folder of the procedure (<dir>\\): pasted long lines degrade on the workstation, so the
  // loader's lines stay within 135 characters, the list form of the verify-only line within 155.

  const SHORT = { "README.md": true, "tools/count.js": true };
  let seen = 0, short = 0;
  for (const [file, text] of sources) {
    for (const line of text.split("\n").filter((l) => /OpenTextFile\("[^"]*\.js",1\)\.ReadAll\(\)\)/.test(l))) {
      const written = line.replace(/^[\s*|]+/, "");
      // A '^' in a pasted line makes the fr-CA keyboard layout reject the whole line.
      assert.ok(!written.includes("^"), `${file}: '^' in a console line\n${written}`);
      if (SHORT[file]) {
        const limit = /^(var )?ENGRAM_SPARX_VERIFY=\[/.test(written) ? 155 : 135;
        // An import line names the flag false (belt and braces): a line that runs a builder and does not verify says so.
        if (/\.js",1\)/.test(written) && !/count\.js"/.test(written) && file === "README.md") assert.match(written, /^var ENGRAM_SPARX_VERIFY=(false|true|\[[^\]]*\]);eval\(/, written);
        assert.ok(written.length <= limit, `${file}: ${written.length} characters as written (at most ${limit})\n${written}`);
        short++;
      }
      const typed = written.replace(/"[^"]*\.js"/g, `"${path}"`);
      assert.ok(typed.length <= MAX, `${file}: ${typed.length} characters\n${typed}`);
      seen++;
    }
  }
  assert.ok(seen >= 5 && short >= 5, `${seen} console line(s) found, ${short} held to the short limit`);
});
