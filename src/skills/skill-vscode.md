---
name: engram
description: "Use the TypeScript engram CLI from VS Code Copilot Chat to build and query a project knowledge graph."
trigger: /engram
---

# /engram

Use engram from VS Code Copilot Chat to build, update, and query the project knowledge graph stored in `.engram/`.

## Usage

```bash
/engram .
/engram . --update
/engram . --cluster-only
/engram . --pdf-ocr auto
/engram . --wiki
/engram query "architecture question"
/engram summary --graph .engram/graph.json
/engram review-delta --graph .engram/graph.json
```

## Rules

- If no path is provided, use `.`.
- Run the installed TypeScript CLI with `engram`, not Python.
- Before answering architecture questions, read `.engram/GRAPH_REPORT.md` when it exists.
- If `.engram/wiki/index.md` exists, navigate the wiki for deep questions.
- If `.engram/graph.json` is missing but `.engram/graph.json` exists, run `engram migrate-state --dry-run` before relying on legacy state.
- If `.engram/needs_update` exists or `.engram/branch.json` has `stale=true`, warn before relying on semantic results and run `/engram . --update` when appropriate.
- After modifying code files, run `npx engram hook-rebuild` to keep the graph current.

## Minimal Execution

```bash
command -v engram >/dev/null 2>&1 || npm install -g engram
engram . --wiki
```

VS Code Copilot Chat also reads `.github/copilot-instructions.md`, so graph context is always available without a hook.
