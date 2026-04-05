"""engram CLI - `engram install` sets up the Claude Code skill."""
from __future__ import annotations
import json
import re
import shutil
import sys
from pathlib import Path

_SKILL_REGISTRATION = (
    "\n# engram\n"
    "- **engram** (`~/.claude/skills/engram/SKILL.md`) "
    "- any input to knowledge graph. Trigger: `/engram`\n"
    "When the user types `/engram`, invoke the Skill tool "
    "with `skill: \"engram\"` before doing anything else.\n"
)


def _bundled_skill() -> Path:
    """Path to the skill.md bundled with this package."""
    return Path(__file__).parent / "skill.md"


def install() -> None:
    skill_src = _bundled_skill()
    if not skill_src.exists():
        print("error: skill.md not found in package - reinstall engram", file=sys.stderr)
        sys.exit(1)

    # Copy skill to ~/.claude/skills/engram/SKILL.md
    skill_dst = Path.home() / ".claude" / "skills" / "engram" / "SKILL.md"
    skill_dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(skill_src, skill_dst)
    print(f"  skill installed  →  {skill_dst}")

    # Register in ~/.claude/CLAUDE.md
    claude_md = Path.home() / ".claude" / "CLAUDE.md"
    if claude_md.exists():
        content = claude_md.read_text()
        if "engram" in content:
            print(f"  CLAUDE.md        →  already registered (no change)")
        else:
            claude_md.write_text(content.rstrip() + _SKILL_REGISTRATION)
            print(f"  CLAUDE.md        →  skill registered in {claude_md}")
    else:
        claude_md.parent.mkdir(parents=True, exist_ok=True)
        claude_md.write_text(_SKILL_REGISTRATION.lstrip())
        print(f"  CLAUDE.md        →  created at {claude_md}")

    print()
    print("Done. Open Claude Code in any directory and type:")
    print()
    print("  /engram .")
    print()


_CLAUDE_MD_SECTION = """\
## engram

This project has a engram knowledge graph at .engram/.

Rules:
- Before answering architecture or codebase questions, read .engram/GRAPH_REPORT.md for god nodes and community structure
- If .engram/wiki/index.md exists, navigate it instead of reading raw files
- After modifying code files in this session, run `python3 -c "from engram.watch import _rebuild_code; from pathlib import Path; _rebuild_code(Path('.'))"` to keep the graph current
"""

_CLAUDE_MD_MARKER = "## engram"


def claude_install(project_dir: Path | None = None) -> None:
    """Write the engram section to the local CLAUDE.md."""
    target = (project_dir or Path(".")) / "CLAUDE.md"

    if target.exists():
        content = target.read_text()
        if _CLAUDE_MD_MARKER in content:
            print("engram already configured in CLAUDE.md")
            return
        new_content = content.rstrip() + "\n\n" + _CLAUDE_MD_SECTION
    else:
        new_content = _CLAUDE_MD_SECTION

    target.write_text(new_content)
    print(f"engram section written to {target.resolve()}")
    print()
    print("Claude Code will now check the knowledge graph before answering")
    print("codebase questions and rebuild it after code changes.")


def claude_uninstall(project_dir: Path | None = None) -> None:
    """Remove the engram section from the local CLAUDE.md."""
    target = (project_dir or Path(".")) / "CLAUDE.md"

    if not target.exists():
        print("No CLAUDE.md found in current directory - nothing to do")
        return

    content = target.read_text()
    if _CLAUDE_MD_MARKER not in content:
        print("engram section not found in CLAUDE.md - nothing to do")
        return

    # Remove the ## engram section: from the marker to the next ## heading or EOF
    cleaned = re.sub(
        r"\n*## engram\n.*?(?=\n## |\Z)",
        "",
        content,
        flags=re.DOTALL,
    ).rstrip()
    if cleaned:
        target.write_text(cleaned + "\n")
    else:
        target.unlink()
        print(f"CLAUDE.md was empty after removal - deleted {target.resolve()}")
        return

    print(f"engram section removed from {target.resolve()}")


def main() -> None:
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help"):
        print("Usage: engram <command>")
        print()
        print("Commands:")
        print("  install                 copy skill to ~/.claude/skills/ and register in CLAUDE.md")
        print("  benchmark [graph.json]  measure token reduction vs naive full-corpus approach")
        print("  hook install            install post-commit git hook (auto-rebuilds graph on commit)")
        print("  hook uninstall          remove post-commit git hook")
        print("  hook status             check if hook is installed")
        print("  claude install          write engram section to local CLAUDE.md")
        print("  claude uninstall        remove engram section from local CLAUDE.md")
        print()
        return

    cmd = sys.argv[1]
    if cmd == "install":
        install()
    elif cmd == "claude":
        subcmd = sys.argv[2] if len(sys.argv) > 2 else ""
        if subcmd == "install":
            claude_install()
        elif subcmd == "uninstall":
            claude_uninstall()
        else:
            print("Usage: engram claude [install|uninstall]", file=sys.stderr)
            sys.exit(1)
    elif cmd == "hook":
        from engram.hooks import install as hook_install, uninstall as hook_uninstall, status as hook_status
        subcmd = sys.argv[2] if len(sys.argv) > 2 else ""
        if subcmd == "install":
            print(hook_install(Path(".")))
        elif subcmd == "uninstall":
            print(hook_uninstall(Path(".")))
        elif subcmd == "status":
            print(hook_status(Path(".")))
        else:
            print("Usage: engram hook [install|uninstall|status]", file=sys.stderr)
            sys.exit(1)
    elif cmd == "benchmark":
        from engram.benchmark import run_benchmark, print_benchmark
        graph_path = sys.argv[2] if len(sys.argv) > 2 else ".engram/graph.json"
        # Try to load corpus_words from detect output
        corpus_words = None
        detect_path = Path(".engram_detect.json")
        if detect_path.exists():
            try:
                detect_data = json.loads(detect_path.read_text())
                corpus_words = detect_data.get("total_words")
            except Exception:
                pass
        result = run_benchmark(graph_path, corpus_words=corpus_words)
        print_benchmark(result)
    else:
        print(f"error: unknown command '{cmd}'", file=sys.stderr)
        print("Run 'engram --help' for usage.", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
