#!/usr/bin/env python3
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

EXPORTED_DIR = Path(__file__).resolve().parent
UMBRELLA_ROOT = EXPORTED_DIR.parent
MANIFEST_PATH = UMBRELLA_ROOT / "contracts" / "manifest.json"
WORKSPACE_ROOT = UMBRELLA_ROOT.parent
LOCK_NAME = ".contracts.lock.json"

LOCK_VERSION = 1


class ContractError(Exception):
    pass


def load_manifest(path: Path = MANIFEST_PATH) -> dict[str, Any]:
    if not path.is_file():
        raise ContractError(f"manifest not found: {path}")
    with open(path, encoding="utf-8") as f:
        manifest = json.load(f)
    if manifest.get("manifestVersion") != 1:
        raise ContractError(
            f"unsupported manifestVersion {manifest.get('manifestVersion')!r}; "
            f"this tool speaks 1"
        )
    return manifest


def contracts_for_consumer(
    manifest: dict[str, Any], repo: str, *, active_only: bool = True,
) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    out = []
    for contract in manifest["contracts"]:
        if active_only and contract.get("status") != "active":
            continue
        for consumer in contract["consumers"]:
            if consumer["repo"] == repo:
                out.append((contract, consumer))
    return out


def consumer_repos(manifest: dict[str, Any]) -> list[str]:
    seen = []
    for contract in manifest["contracts"]:
        for consumer in contract["consumers"]:
            if consumer["repo"] not in seen:
                seen.append(consumer["repo"])
    return seen


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def short(digest: str | None) -> str:
    return (digest or "?")[:8]


def extract_int(text: str, pattern: str, where: str) -> int:
    hits = re.findall(pattern, text)
    if len(hits) != 1:
        raise ContractError(
            f"{where}: expected exactly 1 match for {pattern!r}, found {len(hits)}.\n"
            f"  The constant was renamed, reformatted, or duplicated.\n"
            f"  Update `extract` in contracts/manifest.json."
        )
    return int(hits[0])


RELATIONS: dict[str, tuple[Callable[[int, int], bool], str]] = {
    "eq": (lambda consumer, producer: consumer == producer, "=="),
    "lte": (lambda consumer, producer: consumer <= producer, "<="),
    "gte": (lambda consumer, producer: consumer >= producer, ">="),
}


def check_relation(name: str, consumer_value: int, producer_value: int) -> bool:
    if name not in RELATIONS:
        raise ContractError(
            f"unknown relation {name!r}; known: {', '.join(sorted(RELATIONS))}"
        )
    return RELATIONS[name][0](consumer_value, producer_value)


def relation_symbol(name: str) -> str:
    return RELATIONS[name][1] if name in RELATIONS else name


def _load_generators() -> dict[str, Callable[[bytes], bytes]]:
    from generators.consumer_manifest import app_manifest, crawler_manifest, miniapp_manifest, server_manifest
    return {
        "app_manifest": app_manifest,
        "crawler_manifest": crawler_manifest,
        "miniapp_manifest": miniapp_manifest,
        "server_manifest": server_manifest,
    }


def run_generator(name: str, producer_bytes: bytes) -> bytes:
    generators = _load_generators()
    if name not in generators:
        raise ContractError(
            f"unknown generator {name!r}; known: {', '.join(sorted(generators))}"
        )
    return generators[name](producer_bytes)


FLEET_TOKEN_ENV = "FLEET_READ_TOKEN"
API = "https://api.github.com"


def _fleet_token() -> str | None:
    """A workflow's own GITHUB_TOKEN reads only its own repository, so
    cross-repo reads need this fine-grained token."""
    return os.environ.get(FLEET_TOKEN_ENV) or None


def _auth_header() -> dict[str, str]:
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    return {"Authorization": f"Bearer {token}"} if token else {}


def _api_get(path: str, accept: str, token: str) -> bytes | None:
    url = f"{API}{path}"
    request = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {token}",
        "Accept": accept,
        "X-GitHub-Api-Version": "2022-11-28",
    })
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise ContractError(f"GET {url} failed: HTTP {exc.code}") from exc
    except urllib.error.URLError as exc:
        raise ContractError(f"GET {url} failed: {exc.reason}") from exc


def resolve_ref(repo_cfg: dict[str, str]) -> str:
    """With FLEET_READ_TOKEN set, through the authenticated REST API, which can
    see private repositories and allows 5,000 requests an hour. Without it,
    through anonymous `git ls-remote`, which only works for public ones but
    is not rate-limited the way anonymous api.github.com (60 an hour) is.
    """
    token = _fleet_token()
    if token:
        sha = _api_get(f"/repos/{repo_cfg['github']}/commits/{repo_cfg['branch']}",
                       "application/vnd.github.sha", token)
        if sha is None:
            raise ContractError(
                f"{repo_cfg['github']} has no branch {repo_cfg['branch']!r}, "
                f"or {FLEET_TOKEN_ENV} cannot read it"
            )
        return sha.decode("ascii").strip()
    url = f"https://github.com/{repo_cfg['github']}.git"
    proc = subprocess.run(
        ["git", "ls-remote", url, repo_cfg["branch"]],
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        raise ContractError(
            f"git ls-remote failed for {repo_cfg['github']}: {proc.stderr.strip()}"
            f" (private repositories need {FLEET_TOKEN_ENV})"
        )
    line = proc.stdout.strip().split("\n")[0]
    if not line:
        raise ContractError(
            f"{repo_cfg['github']} has no branch {repo_cfg['branch']!r}"
        )
    return line.split()[0]


def fetch_raw(repo_cfg: dict[str, str], commit: str, path: str) -> bytes | None:
    token = _fleet_token()
    if token:
        return _api_get(f"/repos/{repo_cfg['github']}/contents/{path}?ref={commit}",
                        "application/vnd.github.raw", token)
    url = f"https://raw.githubusercontent.com/{repo_cfg['github']}/{commit}/{path}"
    request = urllib.request.Request(url, headers=_auth_header())
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise ContractError(f"GET {url} failed: HTTP {exc.code}") from exc
    except urllib.error.URLError as exc:
        raise ContractError(f"GET {url} failed: {exc.reason}") from exc


def local_root(manifest: dict[str, Any], repo: str) -> Path:
    return WORKSPACE_ROOT / manifest["repos"][repo]["dir"]


def read_local(root: Path, path: str) -> bytes | None:
    target = root / path
    return target.read_bytes() if target.is_file() else None


def git_head(root: Path) -> str:
    proc = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "HEAD"],
        capture_output=True, text=True,
    )
    return proc.stdout.strip() if proc.returncode == 0 else "unknown"


def read_local_producer(root: Path, path: str, label: str) -> tuple[bytes | None, str]:
    content = read_local(root, path)
    if content is None:
        return None, git_head(root)
    proc = subprocess.run(
        ["git", "-C", str(root), "show", f"HEAD:{path}"], capture_output=True,
    )
    if proc.returncode != 0:
        raise ContractError(
            f"{label}:{path} exists on disk but not in git HEAD.\n"
            f"  Commit it first — a lock must reference content CI can fetch."
        )
    if proc.stdout != content:
        raise ContractError(
            f"{label}:{path} has uncommitted changes "
            f"(HEAD {short(sha256(proc.stdout))}, worktree {short(sha256(content))}).\n"
            f"  Commit them first — a lock must reference content CI can fetch."
        )
    return content, git_head(root)


def git_branch(root: Path) -> str:
    proc = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "--abbrev-ref", "HEAD"],
        capture_output=True, text=True,
    )
    return proc.stdout.strip() if proc.returncode == 0 else "?"


def git_dirty_count(root: Path) -> int:
    proc = subprocess.run(
        ["git", "-C", str(root), "status", "--porcelain"],
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        return -1
    return len([line for line in proc.stdout.splitlines() if line.strip()])


def load_lock(root: Path) -> dict[str, Any]:
    path = root / LOCK_NAME
    if not path.is_file():
        return {"lockVersion": LOCK_VERSION, "contracts": {}}
    with open(path, encoding="utf-8") as f:
        lock = json.load(f)
    if lock.get("lockVersion") != LOCK_VERSION:
        raise ContractError(
            f"{path}: lockVersion {lock.get('lockVersion')!r}, expected {LOCK_VERSION}. "
            f"Re-run `pull` to rewrite it."
        )
    lock.setdefault("contracts", {})
    return lock


def write_lock(root: Path, repo: str, entries: dict[str, Any]) -> None:
    lock = {
        "lockVersion": LOCK_VERSION,
        "repo": repo,
        "note": (
            "Written by sync_contracts.py. Do not hand-edit, and never resolve a "
            "merge conflict here by hand - take either side, then re-run "
            "`pull --repo " + repo + "`."
        ),
        "contracts": dict(sorted(entries.items())),
    }
    path = root / LOCK_NAME
    path.write_text(json.dumps(lock, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


BUILD_ASSET_SCRIPT = "scripts/copy-build-assets.js"


def pull_fix(repo: str) -> str:
    return (
        f"Fix:   in the umbrella, sync_contracts.py pull --repo {repo}; "
        f"or merge the repo's contract sync pull request"
    )


def check_requirement(name: str, root: Path, path: str) -> str | None:
    if name == "server-build-asset":
        script = root / BUILD_ASSET_SCRIPT
        if not script.is_file():
            return f"{BUILD_ASSET_SCRIPT} not found - cannot verify the file reaches dist/"
        if path not in script.read_text(encoding="utf-8"):
            return (
                f"{path} is not listed in {BUILD_ASSET_SCRIPT}, so it will exist in "
                f"src/ and vanish from dist/ - the container dies at boot"
            )
        return None
    raise ContractError(f"unknown requirement {name!r}")


def _print_stale_lock_entries(manifest: dict[str, Any], repo: str, lock: dict[str, Any]) -> int:
    known = {c["id"] for c in manifest["contracts"]}
    stale = sorted(set(lock["contracts"]) - known)
    for cid in stale:
        print(f"  FAIL  {cid}")
        print("          In the lock but not in the manifest at all.")
        print("          Cause: the contract was renamed or retired.")
        print(f"          {pull_fix(repo)}")
    return len(stale)


def _print_ahead_of_activation(
    manifest: dict[str, Any], lock: dict[str, Any], active_ids: set[str],
) -> None:
    known = {c["id"] for c in manifest["contracts"]}
    for cid in sorted((set(lock["contracts"]) & known) - active_ids):
        print(f"  ahead   {cid} — locked here, not active in the manifest yet")


def cmd_check_repo(manifest: dict[str, Any], repo: str, root: Path) -> int:
    if repo not in manifest["repos"]:
        raise ContractError(
            f"unknown repo {repo!r}; known: {', '.join(sorted(manifest['repos']))}"
        )

    pairs = contracts_for_consumer(manifest, repo)
    planned = [
        c["id"] for c in manifest["contracts"]
        if c.get("status") == "planned"
        and any(x["repo"] == repo for x in c["consumers"])
    ]

    print(f"skkuverse contracts · integrity · {repo}")
    print()

    lock = load_lock(root)
    failures = 0

    if not pairs:
        failures = _print_stale_lock_entries(manifest, repo, lock)
        _print_ahead_of_activation(manifest, lock, set())
        if not failures:
            print(f"  no active contracts for {repo}")
        if planned:
            print(f"  {len(planned)} planned: {', '.join(planned)}")
        print()
        return 1 if failures else 0

    width = max(len(c["id"]) for c, _ in pairs)

    for contract, consumer in pairs:
        cid = contract["id"]
        entry = lock["contracts"].get(cid)
        if entry is None:
            failures += 1
            print(f"  FAIL  {cid:<{width}}  {consumer['path']}")
            print(f"          No entry in {LOCK_NAME}.")
            print(f"          {pull_fix(repo)}")
            continue

        target = root / consumer["path"]
        if not target.is_file():
            failures += 1
            print(f"  FAIL  {cid:<{width}}  {consumer['path']}")
            print("          Declared path does not exist in this repo.")
            print("          Fix:   restore the file, or update contracts/manifest.json in the umbrella")
            continue

        if contract["kind"] == "constant":
            value = extract_int(
                target.read_text(encoding="utf-8"),
                consumer["extract"],
                f"{repo}:{consumer['path']}",
            )
            producer_value = entry.get("producer", {}).get("value")
            relation = consumer.get("relation", "eq")
            symbol = relation_symbol(relation)
            if producer_value is None:
                failures += 1
                print(f"  FAIL  {cid:<{width}}  {consumer['symbol']}={value}")
                print("          Lock has no producer value.")
                print(f"          {pull_fix(repo)}")
            elif check_relation(relation, value, producer_value):
                producer = contract["producer"]
                commit = short(entry.get("producer", {}).get("commit"))
                print(
                    f"  OK    {cid:<{width}}  {consumer['symbol']}={value} {symbol} "
                    f"{producer['repo']} {producer['symbol']}={producer_value} "
                    f"(locked @ {commit})"
                )
            else:
                failures += 1
                producer = contract["producer"]
                print(f"  FAIL  {cid:<{width}}  {consumer['symbol']}={value}")
                print(
                    f"          Invariant violated: {consumer['symbol']} {symbol} "
                    f"{producer['repo']} {producer['symbol']} ({producer_value})"
                )
                print(f"          {contract.get('note', '')}")
        else:
            actual = sha256(target.read_bytes())
            expected = entry.get("sha256")
            if actual == expected:
                print(f"  OK    {cid:<{width}}  {consumer['path']}")
            else:
                failures += 1
                print(f"  FAIL  {cid:<{width}}  {consumer['path']}")
                print(f"          lock  {expected}")
                print(f"          file  {actual}")
                print(f"          The vendored file does not match {LOCK_NAME}.")
                print("          Cause: a hand edit, a partial copy, or a codegen")
                print("                 copy that landed without a lock update.")
                print(f"          {pull_fix(repo)}")

        for requirement in consumer.get("requires", []):
            problem = check_requirement(requirement, root, consumer["path"])
            if problem:
                failures += 1
                print(f"  FAIL  {cid:<{width}}  requires:{requirement}")
                print(f"          {problem}")

    failures += _print_stale_lock_entries(manifest, repo, lock)

    print()
    _print_ahead_of_activation(manifest, lock, {c["id"] for c, _ in pairs})
    if planned:
        print(f"  {len(planned)} planned (skipped): {', '.join(planned)}")
    if failures:
        print(f"  {failures} of {len(pairs)} contracts failed.")
        return 1
    print(f"  {len(pairs)} ok.")
    return 0


def pull_repo(
    manifest: dict[str, Any], repo: str, root: Path, *,
    local: bool, adopt: list[str] | None = None,
) -> tuple[int, list[str]]:
    adopt = adopt or []
    pairs = contracts_for_consumer(manifest, repo)
    if adopt:
        known = {c["id"] for c in manifest["contracts"]}
        unknown = [cid for cid in adopt if cid not in known]
        if unknown:
            raise ContractError(f"unknown contract(s) to adopt: {unknown}")
        have = {c["id"] for c, _ in pairs}
        for contract in manifest["contracts"]:
            if contract["id"] in adopt and contract["id"] not in have:
                pairs += [
                    (contract, consumer)
                    for consumer in contract["consumers"] if consumer["repo"] == repo
                ]
    lines: list[str] = []
    if not pairs:
        planned = [
            c["id"] for c in manifest["contracts"]
            if c.get("status") == "planned"
            and any(x["repo"] == repo for x in c["consumers"])
        ]
        if planned:
            lines.append(f"{len(planned)} planned contracts skipped")
        else:
            lines.append("no contracts")
        return 0, lines

    lock = load_lock(root)
    entries = dict(lock["contracts"])
    changed_files = 0
    lock_changed = False
    width = max(len(c["id"]) for c, _ in pairs)

    for contract, consumer in pairs:
        cid = contract["id"]
        producer = contract["producer"]
        producer_cfg = manifest["repos"][producer["repo"]]

        if local:
            producer_bytes, commit = read_local_producer(
                local_root(manifest, producer["repo"]), producer["path"], producer["repo"],
            )
        else:
            commit = resolve_ref(producer_cfg)
            producer_bytes = fetch_raw(producer_cfg, commit, producer["path"])

        if producer_bytes is None:
            raise ContractError(
                f"{cid}: producer {producer['repo']}:{producer['path']} does not exist "
                f"at {commit}. Either the artifact was not committed, or the manifest "
                f"path is stale."
            )

        previous = entries.get(cid, {})

        if contract["kind"] == "constant":
            producer_value = extract_int(
                producer_bytes.decode("utf-8"),
                producer["extract"],
                f"{producer['repo']}:{producer['path']}",
            )
            target = root / consumer["path"]
            if not target.is_file():
                raise ContractError(
                    f"{cid}: {repo}:{consumer['path']} does not exist"
                )
            consumer_value = extract_int(
                target.read_text(encoding="utf-8"),
                consumer["extract"],
                f"{repo}:{consumer['path']}",
            )
            entry = {
                "path": consumer["path"],
                "symbol": consumer["symbol"],
                "value": consumer_value,
                "relation": consumer.get("relation", "eq"),
                "producer": {
                    "repo": producer["repo"],
                    "path": producer["path"],
                    "symbol": producer["symbol"],
                    "ref": producer_cfg["branch"],
                    "commit": commit,
                    "value": producer_value,
                },
            }
            if (
                _without_syncedat_and_producer_commit(previous)
                == _without_syncedat_and_producer_commit(entry)
            ):
                entry["syncedAt"] = previous.get("syncedAt", now_iso())
                lines.append(f"{cid:<{width}}  unchanged  ({producer['symbol']}={producer_value})")
            else:
                entry["syncedAt"] = now_iso()
                lock_changed = True
                lines.append(
                    f"{cid:<{width}}  updated    "
                    f"{consumer['symbol']}={consumer_value}, "
                    f"{producer['symbol']}={producer_value} @ {short(commit)}"
                )
            entries[cid] = entry
            continue

        if consumer.get("mode") == "generate":
            new_bytes = run_generator(consumer["generator"], producer_bytes)
        else:
            new_bytes = producer_bytes

        target = root / consumer["path"]
        old_bytes = target.read_bytes() if target.is_file() else None
        if old_bytes != new_bytes:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(new_bytes)
            changed_files += 1

        entry = {
            "path": consumer["path"],
            "sha256": sha256(new_bytes),
            "producer": {
                "repo": producer["repo"],
                "path": producer["path"],
                "ref": producer_cfg["branch"],
                "commit": commit,
                "sha256": sha256(producer_bytes),
            },
        }
        if (
            _without_syncedat_and_producer_commit(previous)
            == _without_syncedat_and_producer_commit(entry)
            and old_bytes == new_bytes
        ):
            entry["syncedAt"] = previous.get("syncedAt", now_iso())
            lines.append(f"{cid:<{width}}  unchanged")
        else:
            entry["syncedAt"] = now_iso()
            lock_changed = True
            lines.append(
                f"{cid:<{width}}  updated    "
                f"{short(previous.get('sha256'))} -> {short(entry['sha256'])}"
            )
        entries[cid] = entry

    known = {c["id"] for c in manifest["contracts"]}
    for cid in sorted(set(entries) - known):
        del entries[cid]
        lock_changed = True
        lines.append(f"{cid:<{width}}  removed    (no longer in the manifest)")

    if lock_changed:
        write_lock(root, repo, entries)
        lines.append(f"wrote {LOCK_NAME}")

    return changed_files, lines


def _without_syncedat_and_producer_commit(entry: dict[str, Any]) -> dict[str, Any]:
    trimmed = {k: v for k, v in entry.items() if k != "syncedAt"}
    producer = trimmed.get("producer")
    if isinstance(producer, dict):
        trimmed["producer"] = {k: v for k, v in producer.items() if k != "commit"}
    return trimmed


def cmd_pull(
    manifest: dict[str, Any], repos: list[str], root: Path | None, *,
    local: bool, adopt: list[str] | None = None,
) -> int:
    total_changed = 0
    needs_commit: list[str] = []
    for repo in repos:
        repo_root = root if root is not None else local_root(manifest, repo)
        if not repo_root.is_dir():
            print(f"  {repo:<9}skipped (no checkout at {repo_root})")
            continue
        changed, lines = pull_repo(
            manifest, repo, repo_root, local=local, adopt=adopt,
        )
        total_changed += changed
        print(f"  {repo}")
        for line in lines:
            print(f"    {line}")
        if changed or any(line.startswith("wrote ") for line in lines):
            needs_commit.append(repo)
    print()
    if needs_commit:
        print(f"  {total_changed} file(s) changed. Commit in: {', '.join(needs_commit)}")
    else:
        print("  everything already in sync — nothing written")
    return 0


def cmd_status(manifest: dict[str, Any], *, remote: bool) -> int:
    mode = "origin/main" if remote else "local working trees"
    location = "" if remote else f" · {WORKSPACE_ROOT}"
    print(f"skkuverse contracts · {mode}{location}")
    print()

    if not remote:
        trees = []
        for repo, cfg in manifest["repos"].items():
            root = WORKSPACE_ROOT / cfg["dir"]
            if not root.is_dir():
                trees.append((repo, "—", "NOT CHECKED OUT"))
                continue
            dirty = git_dirty_count(root)
            state = "clean" if dirty == 0 else f"DIRTY ({dirty} file{'s' if dirty != 1 else ''})"
            trees.append((repo, git_branch(root), state))
        repo_w = max(len(r) for r, _, _ in [*trees, ("repo", "", "")])
        branch_w = max(len(b) for _, b, _ in [*trees, ("", "branch", "")])
        print(f"  {'repo':<{repo_w}}  {'branch':<{branch_w}}  tree")
        for repo, branch, state in trees:
            print(f"  {repo:<{repo_w}}  {branch:<{branch_w}}  {state}")
        print()

    rows: list[tuple[str, str, str, str, str, str]] = []
    counts = {"ok": 0, "drift": 0, "planned": 0}
    notes: list[str] = []

    for contract in manifest["contracts"]:
        cid = contract["id"]
        producer = contract["producer"]
        producer_cfg = manifest["repos"][producer["repo"]]
        planned = contract.get("status") != "active"

        if planned:
            for consumer in contract["consumers"]:
                rows.append((
                    cid, contract["kind"],
                    f"{producer['repo']} {Path(producer['path']).name}",
                    f"{consumer['repo']} {Path(consumer['path']).name}",
                    "PLAN", "",
                ))
                counts["planned"] += 1
            continue

        if remote:
            commit = resolve_ref(producer_cfg)
            producer_bytes = fetch_raw(producer_cfg, commit, producer["path"])
        else:
            commit = "local"
            producer_bytes = read_local(local_root(manifest, producer["repo"]), producer["path"])

        for consumer in contract["consumers"]:
            consumer_cfg = manifest["repos"][consumer["repo"]]
            label_producer = f"{producer['repo']} {Path(producer['path']).name}"
            label_consumer = f"{consumer['repo']} {Path(consumer['path']).name}"

            if producer_bytes is None:
                rows.append((cid, contract["kind"], label_producer, label_consumer,
                             "DRIFT", "producer absent"))
                counts["drift"] += 1
                continue

            if remote:
                consumer_commit = resolve_ref(consumer_cfg)
                consumer_bytes = fetch_raw(consumer_cfg, consumer_commit, consumer["path"])
            else:
                consumer_bytes = read_local(
                    local_root(manifest, consumer["repo"]), consumer["path"],
                )

            if consumer_bytes is None:
                rows.append((cid, contract["kind"], label_producer, label_consumer,
                             "DRIFT", "consumer absent"))
                counts["drift"] += 1
                continue

            if contract["kind"] == "constant":
                producer_value = extract_int(
                    producer_bytes.decode("utf-8"), producer["extract"],
                    f"{producer['repo']}:{producer['path']}",
                )
                consumer_value = extract_int(
                    consumer_bytes.decode("utf-8"), consumer["extract"],
                    f"{consumer['repo']}:{consumer['path']}",
                )
                relation = consumer.get("relation", "eq")
                symbol = relation_symbol(relation)
                detail = f"{consumer_value} {symbol} {producer_value}"
                if check_relation(relation, consumer_value, producer_value):
                    rows.append((cid, contract["kind"], label_producer, label_consumer,
                                 "OK", detail))
                    counts["ok"] += 1
                else:
                    rows.append((cid, contract["kind"], label_producer, label_consumer,
                                 "DRIFT", detail))
                    counts["drift"] += 1
                continue

            if consumer.get("mode") == "generate":
                expected = run_generator(consumer["generator"], producer_bytes)
            else:
                expected = producer_bytes

            if sha256(expected) != sha256(consumer_bytes):
                rows.append((cid, contract["kind"], label_producer, label_consumer,
                             "DRIFT", f"{short(sha256(expected))} vs {short(sha256(consumer_bytes))}"))
                counts["drift"] += 1
                continue

            rows.append((cid, contract["kind"], label_producer, label_consumer, "OK", ""))
            counts["ok"] += 1
            if not remote:
                note = _uncommitted_note(manifest, consumer["repo"], consumer["path"], consumer_bytes)
                if note:
                    notes.append(f"{cid}: {note}")

    _print_rows(rows)
    print()
    print(f"  {counts['ok']} ok · {counts['drift']} drift · {counts['planned']} planned")
    for note in notes:
        print()
        print(f"  ! {note}")
    if not remote:
        print()
        print("  note: --local reports what is checked out, not what is on origin/main.")
        print("        Use `status --remote` for the authoritative answer.")
    return 1 if counts["drift"] else 0


def _uncommitted_note(
    manifest: dict[str, Any], repo: str, path: str, worktree_bytes: bytes,
) -> str | None:
    root = local_root(manifest, repo)
    proc = subprocess.run(
        ["git", "-C", str(root), "show", f"HEAD:{path}"],
        capture_output=True,
    )
    if proc.returncode != 0:
        return f"{repo}:{path} is not in git HEAD at all"
    if proc.stdout != worktree_bytes:
        return (
            f"{repo}:{path} matches the producer but is UNCOMMITTED "
            f"(HEAD {short(sha256(proc.stdout))}, worktree {short(sha256(worktree_bytes))}) "
            f"— commit it or the next CI run goes red"
        )
    return None


def _print_rows(rows: list[tuple[str, str, str, str, str, str]]) -> None:
    if not rows:
        print("  (no contracts)")
        return
    headers = ("CONTRACT", "KIND", "PRODUCER", "CONSUMER", "STATE", "")
    widths = [
        max(len(row[i]) for row in (*rows, headers)) for i in range(5)
    ]
    print("  " + "  ".join(headers[i].ljust(widths[i]) for i in range(5)))
    for row in rows:
        line = "  " + "  ".join(row[i].ljust(widths[i]) for i in range(5))
        print(f"{line}  {row[5]}".rstrip())


def cmd_check_fleet(manifest: dict[str, Any], *, markdown: bool) -> int:
    lines: list[str] = []
    drift = ok = planned = 0

    lock_cache: dict[str, dict[str, Any]] = {}

    def consumer_lock(repo: str) -> dict[str, Any]:
        if repo not in lock_cache:
            cfg = manifest["repos"][repo]
            commit = resolve_ref(cfg)
            raw = fetch_raw(cfg, commit, LOCK_NAME)
            lock_cache[repo] = json.loads(raw) if raw else {"contracts": {}}
        return lock_cache[repo]

    for contract in manifest["contracts"]:
        cid = contract["id"]
        if contract.get("status") != "active":
            planned += len(contract["consumers"])
            lines.append(f"PLAN   {cid}  ({contract.get('status', 'planned')})")
            continue

        producer = contract["producer"]
        producer_cfg = manifest["repos"][producer["repo"]]
        producer_commit = resolve_ref(producer_cfg)
        producer_bytes = fetch_raw(producer_cfg, producer_commit, producer["path"])
        if producer_bytes is None:
            drift += 1
            lines.append(
                f"DRIFT  {cid}  producer {producer['repo']}:{producer['path']} absent "
                f"@ {short(producer_commit)}"
            )
            continue

        if contract["kind"] == "constant":
            current: Any = extract_int(
                producer_bytes.decode("utf-8"), producer["extract"],
                f"{producer['repo']}:{producer['path']}",
            )
            field = "value"
        else:
            current = sha256(producer_bytes)
            field = "sha256"

        for consumer in contract["consumers"]:
            entry = consumer_lock(consumer["repo"])["contracts"].get(cid)
            if entry is None:
                drift += 1
                lines.append(f"DRIFT  {cid}  {consumer['repo']} has no lock entry")
                continue
            locked = entry.get("producer", {}).get(field)
            if locked == current:
                ok += 1
                lines.append(
                    f"OK     {cid}  {producer['repo']} {short(producer_commit)} "
                    f"-> {consumer['repo']}"
                )
            else:
                drift += 1
                lines.append(
                    f"DRIFT  {cid}  {consumer['repo']} is behind\n"
                    f"         producer @ {short(producer_commit)}: {locked!r} -> {current!r}\n"
                    f"         {pull_fix(consumer['repo'])}"
                )

    if markdown:
        print("## skkuverse contract freshness")
        print()
        print("```")
        for line in lines:
            print(line)
        print("```")
        print()
        print(f"**{drift} drift · {ok} ok · {planned} planned**")
    else:
        print("skkuverse contracts · fleet freshness")
        print()
        for line in lines:
            print(f"  {line}")
        print()
        print(f"  {drift} drift · {ok} ok · {planned} planned")
    return 1 if drift else 0


def cmd_explain(manifest: dict[str, Any], contract_id: str) -> int:
    for contract in manifest["contracts"]:
        if contract["id"] != contract_id:
            continue
        producer = contract["producer"]
        print(f"{contract['id']}  [{contract['kind']}, {contract.get('status')}]")
        print()
        print(f"  producer  {producer['repo']}:{producer['path']}")
        if "symbol" in producer:
            print(f"            symbol {producer['symbol']}  extract {producer['extract']!r}")
        if "derivedFrom" in producer:
            print(f"            derived from {', '.join(producer['derivedFrom'])}")
        if "generatedBy" in producer:
            print(f"            generated by {producer['generatedBy']}")
        for consumer in contract["consumers"]:
            print(f"  consumer  {consumer['repo']}:{consumer['path']}")
            detail = []
            if "mode" in consumer:
                detail.append(f"mode {consumer['mode']}")
            if "generator" in consumer:
                detail.append(f"generator {consumer['generator']}")
            if "relation" in consumer:
                detail.append(f"relation {consumer['symbol']} {relation_symbol(consumer['relation'])} producer")
            if consumer.get("requires"):
                detail.append(f"requires {', '.join(consumer['requires'])}")
            if detail:
                print(f"            {'; '.join(detail)}")
        if contract.get("note"):
            print()
            print(f"  {contract['note']}")
        return 0
    known = ", ".join(c["id"] for c in manifest["contracts"])
    raise ContractError(f"unknown contract {contract_id!r}; known: {known}")


def cmd_validate_manifest(manifest: dict[str, Any]) -> int:
    errors: list[str] = []
    seen: set[str] = set()
    repos = manifest["repos"]

    for repo, cfg in repos.items():
        for field in ("github", "branch", "dir"):
            if field not in cfg:
                errors.append(f"repos.{repo}: missing {field!r}")

    for contract in manifest["contracts"]:
        cid = contract.get("id")
        if not cid:
            errors.append("a contract has no id")
            continue
        if cid in seen:
            errors.append(f"{cid}: duplicate id")
        seen.add(cid)

        if contract.get("kind") not in ("file", "constant"):
            errors.append(f"{cid}: kind must be file or constant")
        if contract.get("status") not in ("active", "planned", "retired"):
            errors.append(f"{cid}: status must be active, planned or retired")

        producer = contract.get("producer", {})
        if producer.get("repo") not in repos:
            errors.append(f"{cid}: producer repo {producer.get('repo')!r} not in repos")
        if not producer.get("path"):
            errors.append(f"{cid}: producer has no path")

        if contract.get("kind") == "constant":
            for field in ("symbol", "extract"):
                if field not in producer:
                    errors.append(f"{cid}: constant producer needs {field!r}")
            if "extract" in producer:
                errors.extend(_check_regex(cid, "producer", producer["extract"]))

        if not contract.get("consumers"):
            errors.append(f"{cid}: no consumers")

        for consumer in contract.get("consumers", []):
            where = f"{cid}/{consumer.get('repo')}"
            if consumer.get("repo") not in repos:
                errors.append(f"{where}: repo not in repos")
            own_export = producer.get("repo") == "umbrella" and consumer.get("path") != producer.get("path")
            if consumer.get("repo") == producer.get("repo") and not own_export:
                errors.append(f"{where}: producer and consumer are the same repo")
            if not consumer.get("path"):
                errors.append(f"{where}: no path")
            if contract.get("kind") == "constant":
                for field in ("symbol", "extract"):
                    if field not in consumer:
                        errors.append(f"{where}: constant consumer needs {field!r}")
                if "extract" in consumer:
                    errors.extend(_check_regex(where, "consumer", consumer["extract"]))
                relation = consumer.get("relation", "eq")
                if relation not in RELATIONS:
                    errors.append(f"{where}: unknown relation {relation!r}")
            else:
                mode = consumer.get("mode")
                if mode not in ("copy", "generate"):
                    errors.append(f"{where}: mode must be copy or generate")
                if mode == "generate":
                    if "generator" not in consumer:
                        errors.append(f"{where}: mode generate needs a generator")
                    else:
                        try:
                            if consumer["generator"] not in _load_generators():
                                errors.append(
                                    f"{where}: unknown generator {consumer['generator']!r}"
                                )
                        except ImportError as exc:
                            errors.append(f"{where}: generator import failed: {exc}")

    print("skkuverse contracts · manifest validation")
    print()
    if errors:
        for error in errors:
            print(f"  ERROR  {error}")
        print()
        print(f"  {len(errors)} problem(s)")
        return 1
    total = len(manifest["contracts"])
    active = sum(1 for c in manifest["contracts"] if c.get("status") == "active")
    print(f"  OK  {total} contracts ({active} active), {len(repos)} repos")
    return 0


def _check_regex(where: str, side: str, pattern: str) -> list[str]:
    try:
        compiled = re.compile(pattern)
    except re.error as exc:
        return [f"{where}: {side} extract is not a valid regex: {exc}"]
    if compiled.groups != 1:
        return [
            f"{where}: {side} extract must have exactly 1 capture group, "
            f"has {compiled.groups}"
        ]
    return []


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="sync_contracts.py",
        description="Cross-repo config contract sync for skkuverse.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    status = sub.add_parser("status", help="every contract at a glance")
    status.add_argument("--remote", action="store_true",
                        help="read origin/main instead of local working trees")
    status.add_argument("--local", action="store_true",
                        help="read local working trees (default)")

    check = sub.add_parser("check", help="verify contracts")
    check.add_argument("--repo", help="integrity edge for one repo (offline, CI mode)")
    check.add_argument("--root", default=".", help="that repo's checkout (default: .)")
    check.add_argument("--fleet", action="store_true",
                       help="freshness edge across every repo (network)")
    check.add_argument("--format", choices=("text", "markdown"), default="text")

    pull = sub.add_parser("pull", help="adopt upstream and rewrite locks")
    pull.add_argument("--repo", help="one repo")
    pull.add_argument("--all", action="store_true", help="every consumer repo")
    pull.add_argument("--root", help="that repo's checkout (default: the sibling dir)")
    pull.add_argument("--local", action="store_true",
                      help="read producers from sibling working trees, not origin/main")
    pull.add_argument("--adopt", action="append", metavar="CONTRACT_ID",
                      help="also pull this contract even if it is still `planned`, "
                           "so a consumer can land its lock before the activation "
                           "flips. Repeatable.")

    explain = sub.add_parser("explain", help="print the full chain for one contract")
    explain.add_argument("contract_id")

    sub.add_parser("validate-manifest", help="schema + self-consistency")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    manifest = load_manifest()

    if args.command == "status":
        return cmd_status(manifest, remote=args.remote)

    if args.command == "check":
        if args.fleet:
            return cmd_check_fleet(manifest, markdown=args.format == "markdown")
        if not args.repo:
            raise ContractError("check needs either --repo <name> or --fleet")
        return cmd_check_repo(manifest, args.repo, Path(args.root).resolve())

    if args.command == "pull":
        if args.all:
            repos = consumer_repos(manifest)
        elif args.repo:
            repos = [args.repo]
        else:
            raise ContractError("pull needs either --repo <name> or --all")
        for repo in repos:
            if repo not in manifest["repos"]:
                raise ContractError(f"unknown repo {repo!r}")
        root = Path(args.root).resolve() if args.root else None
        if root is not None and len(repos) > 1:
            raise ContractError("--root applies to a single --repo, not --all")
        return cmd_pull(
            manifest, repos, root, local=args.local, adopt=args.adopt,
        )

    if args.command == "explain":
        return cmd_explain(manifest, args.contract_id)

    if args.command == "validate-manifest":
        return cmd_validate_manifest(manifest)

    raise ContractError(f"unhandled command {args.command!r}")


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ContractError as error:
        print(f"\nERROR: {error}", file=sys.stderr)
        sys.exit(2)
