#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

HANGUL = re.compile(r"[가-힣]")
FRONTMATTER = re.compile(r"\A---\n(.*?)\n---\n", re.S)
KEY = re.compile(r"^([A-Za-z][\w-]*):\s*(.*)$", re.M)

REQUIRED_KEYS = {"title", "type", "status", "owner", "last-updated", "audience"}
ENUMS = {
    "status": {"draft", "accepted", "superseded", "deprecated"},
    "audience": {"internal", "public"},
}
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

DOC_FOLDERS = {
    "tutorials", "how-to", "reference", "explanation",
    "decisions", "flows", "architecture", "internal", "archive", "plans",
}

ALWAYS_SKIP = (
    ".git/", "node_modules/", "__pycache__/", ".venv/", "venv/",
    "dist/", "build/", ".next/", ".expo/", "coverage/",
    "ios/Pods/", "android/", "vendor/", ".mypy_cache/", ".ruff_cache/",
)

CONFIG_NAME = ".conventions.json"

ALLOW_MARKER = "conventions:allow-korean"


class CheckerCannotRun(Exception):
    pass


def load_config(root: Path) -> dict:
    path = root / CONFIG_NAME
    if not path.is_file():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise CheckerCannotRun(f"{CONFIG_NAME} is not valid JSON: {exc}") from exc


def walk(root: Path, suffixes: tuple[str, ...] | None = None):
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(root).as_posix()
        if any(part in rel for part in ALWAYS_SKIP):
            continue
        if suffixes and path.suffix not in suffixes:
            continue
        yield rel, path


def check_language(root: Path, config: dict) -> list[str]:
    allowed = config.get("productCopy", [])
    scanned = config.get("language", {}).get("include", ["docs", "README.md", "CLAUDE.md"])
    findings = []

    for rel, path in walk(root, (".md",)):
        if not any(rel == s or rel.startswith(s.rstrip("/") + "/") for s in scanned):
            continue
        if any(_path_matches_glob(rel, pattern) for pattern in allowed):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        lines = [
            i for i, line in enumerate(text.splitlines(), 1)
            if HANGUL.search(line) and ALLOW_MARKER not in line
        ]
        if lines:
            shown = ", ".join(str(n) for n in lines[:5])
            more = f" (+{len(lines) - 5} more)" if len(lines) > 5 else ""
            findings.append(f"{rel}: Korean on line(s) {shown}{more}")
    return findings


def _path_matches_glob(rel: str, pattern: str) -> bool:
    regex = re.escape(pattern).replace(r"\*\*/", "(?:.*/)?").replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
    return re.fullmatch(regex, rel) is not None


def check_frontmatter(root: Path, config: dict) -> list[str]:
    docs = root / "docs"
    if not docs.is_dir():
        return []

    exempt = set(config.get("frontmatterExempt", []))
    findings = []

    for rel, path in walk(docs, (".md",)):
        rel = f"docs/{rel}"
        if rel in exempt or Path(rel).name.startswith("_"):
            continue
        text = path.read_text(encoding="utf-8")
        match = FRONTMATTER.match(text)
        if not match:
            findings.append(f"{rel}: no frontmatter")
            continue
        keys = dict(KEY.findall(match.group(1)))
        missing = REQUIRED_KEYS - set(keys)
        if missing:
            findings.append(f"{rel}: missing {sorted(missing)}")
        for key, allowed in ENUMS.items():
            if key in keys and keys[key] not in allowed:
                findings.append(f"{rel}: {key}={keys[key]!r} not in {sorted(allowed)}")
        if "last-updated" in keys and not DATE.match(keys["last-updated"]):
            findings.append(f"{rel}: last-updated {keys['last-updated']!r} is not YYYY-MM-DD")
    return findings


def check_structure(root: Path, config: dict) -> list[str]:
    docs = root / "docs"
    if not docs.is_dir():
        return []
    allowed = DOC_FOLDERS | set(config.get("extraDocFolders", []))
    return [
        f"docs/{child.name}/: not a Diataxis folder (allowed: {', '.join(sorted(allowed))})"
        for child in sorted(docs.iterdir())
        if child.is_dir() and child.name not in allowed
    ]


CHECKS = {
    "language": check_language,
    "frontmatter": check_frontmatter,
    "structure": check_structure,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="lint_conventions.py",
        description="Check a repo against the shared SKKUverse conventions.",
    )
    parser.add_argument("--root", default=".", help="the repo to check (default: .)")
    parser.add_argument(
        "--only", choices=sorted(CHECKS), action="append",
        help="run just this check; repeatable. Useful while a repo is mid-migration.",
    )
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    if not root.is_dir():
        raise CheckerCannotRun(f"{root} is not a directory")
    config = load_config(root)
    selected = args.only or sorted(CHECKS)

    print(f"skkuverse conventions · {root.name}")
    print()

    total = 0
    for name in selected:
        findings = CHECKS[name](root, config)
        total += len(findings)
        if findings:
            print(f"  FAIL  {name}")
            for finding in findings[:20]:
                print(f"          {finding}")
            if len(findings) > 20:
                print(f"          … and {len(findings) - 20} more")
        else:
            print(f"  OK    {name}")

    print()
    if total:
        print(f"  {total} finding(s)")
        print("  Conventions: CLAUDE.md and docs/README.md in the skkuverse umbrella repository")
        print(f"  Declare a legitimate exception in {CONFIG_NAME}, not by weakening the rule.")
        return 1
    print("  all conventions satisfied")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except CheckerCannotRun as error:
        print(f"\nERROR: {error}", file=sys.stderr)
        sys.exit(2)
