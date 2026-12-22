#!/usr/bin/env python3
"""Save the desktop layout or restore it onto a clean T3 Code release."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent
UPSTREAM = "https://github.com/pingdotgg/t3code.git"
PIN = ROOT / "upstream.json"
PATCH = ROOT / "integration.patch"
OVERLAY = ROOT / "overlay"
COMPONENTS = Path("apps/web/src/components")
GROUP = COMPONENTS / "workspaces"
ADDITIONS = [Path("WORKSPACES.md"), COMPONENTS / "chat/agentLaunchTitle.ts"]


def git(folder, *args):
    return subprocess.check_output(["git", "-C", str(folder), *map(str, args)])


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def check_version(tag):
    require(re.fullmatch(r"v\d+\.\d+\.\d+(?:[-.][\w.-]+)?", tag), "Expected a release tag such as v0.1.16")


def snapshot(src, tag, pin):
    check_version(tag)
    base = git(src, "rev-parse", "refs/tags/" + tag + "^{commit}").decode().strip()
    if tag == pin.get("tag"):
        require(base == pin["commit"], "Tag does not match the recorded commit")
    git(src, "merge-base", "--is-ancestor", base, "HEAD")
    paths = (ROOT / "integration-files.txt").read_text().splitlines()
    files = ADDITIONS + sorted(
        p.relative_to(src) for p in (src / GROUP).glob("*")
        if p.suffix in {".ts", ".tsx", ".css"} and not p.name.startswith(".")
    )
    require(GROUP / "WorkspaceNav.tsx" in files, "Workspace source missing")
    tracked = set(git(src, "diff", "--name-only", base, "--", "apps/web/src").decode().splitlines())
    untracked = set(git(src, "ls-files", "--others", "--exclude-standard", "--", "apps/web/src").decode().splitlines())
    extra = (tracked | untracked) - set(paths) - set(map(str, files))
    require(not extra, f"Review unlisted Web changes before exporting: {sorted(extra)}")
    for name in files:
        require((src / name).is_file() and not (src / name).is_symlink(), f"Invalid file {name}")
        require(not git(src, "ls-tree", base, "--", name), f"Upstream now owns {name}")
    for name in paths:
        require(name.startswith("apps/web/src/") and ".." not in Path(name).parts, name)
        require(git(src, "ls-tree", base, "--", name) and (src / name).is_file(), f"Check integration path {name}")
    patch = git(src, "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--full-index", base, "--", *paths)
    require(patch, "No integration changes found")
    for name in files:
        target = OVERLAY / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / name, target)
    for old in (OVERLAY / GROUP).glob("*"):
        if old.is_file() and old.relative_to(OVERLAY) not in files:
            require(False, f"Review and remove stale layout file {old.name} before exporting")
    PATCH.write_bytes(patch)
    PIN.write_text(json.dumps({"tag": tag, "commit": base}, indent=2) + "\n")
    print(f"Saved {len(files)} layout files and {patch.count(b'diff --git ')} integration changes for {tag}")


def restore(dst, tag, pin):
    check_version(tag)
    require(not dst.exists(), "Choose a new destination directory")
    git(dst.parent, "clone", "--filter=blob:none", "--depth=1", "--sparse",
        "--branch", tag, UPSTREAM, dst)
    head = git(dst, "rev-parse", "HEAD").decode().strip()
    if tag == pin["tag"]:
        require(head == pin["commit"], "Release differs from recorded commit")
    git(dst, "sparse-checkout", "set", *(ROOT / "sparse-checkout.txt").read_text().splitlines())
    git(dst, "switch", "-c", "local/workspace-tabs")
    files = ADDITIONS + [p.relative_to(OVERLAY) for p in (OVERLAY / GROUP).glob("*") if p.is_file() and p.suffix in {".ts", ".tsx", ".css"}]
    for name in files:
        require(not (dst / name).exists(), f"Upstream now owns {name}")
    git(dst, "apply", "--check", PATCH)
    git(dst, "apply", PATCH)
    for name in files:
        (dst / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(OVERLAY / name, dst / name)
    print(f"Restored {tag} in {dst}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["export", "restore"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("--version", help="Explicit upstream release tag for a migration")
    args = parser.parse_args()
    pinned = json.loads(PIN.read_text()) if PIN.exists() else {}
    version = args.version or pinned.get("tag")
    require(version, "Supply --version for the first export")
    action = restore if args.action == "restore" else snapshot
    action(args.directory.expanduser().resolve(), version, pinned)
