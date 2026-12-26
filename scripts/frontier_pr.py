#!/usr/bin/env python3
"""Keep ONE frontier-snapshot pull request up to date. Run by the frontier-scan Managed Agent.

  python3 scripts/frontier_pr.py start
      Continue the open monitor PR if there is one, else make a fresh branch from main.
  python3 scripts/frontier_pr.py save --title "..." --body-file /tmp/pr-body.md
      Check the snapshot, commit it, push it, and create or update the draft PR.

It never pushes to main, never merges, and refuses to change any file but the snapshot.
$GITHUB_TOKEN is a placeholder in the sandbox: the vault swaps in the real token on the way out.
"""
import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import tempfile

REPO = "cla1redonald/proveit"
API = f"https://api.github.com/repos/{REPO}"
PREFIX = "frontier-scan/"
SNAPSHOT = "docs/frontier-snapshot.md"
LABELS = ["automated", "frontier-scan", "ai-currency"]
LAST = "refs/frontier/last"  # the last commit this script made or checked out
BODY_COPY = os.path.join(tempfile.gettempdir(), "frontier-pr-current-body.md")
IDENTITY = ["-c", "user.name=frontier-scan-bot", "-c", "user.email=frontier-scan@proveit.invalid"]


def stop(message):
    print(f"STOP: {message}", file=sys.stderr)
    sys.exit(1)


def git(*args, check=True):
    result = subprocess.run(["git", *args], capture_output=True, text=True)
    if check and result.returncode != 0:
        stop(f"git {' '.join(args[:3])} failed: {(result.stderr or result.stdout).strip()[:400]}")
    return result


def api(method, path, payload=None):
    """Call the GitHub API. Any failure stops the run: 'no answer' must never look like 'no PR'."""
    command = [
        "curl", "-sS", "--max-time", "30", "-X", method, "-w", "\n%{http_code}",
        "-H", f"Authorization: Bearer {os.environ.get('GITHUB_TOKEN', '')}",
        "-H", "Accept: application/vnd.github+json",
    ]
    if payload is not None:
        command += ["--data-binary", "@-"]
    result = subprocess.run(
        command + [API + path],
        input=json.dumps(payload) if payload is not None else None,
        capture_output=True, text=True,
    )
    if result.returncode != 0:
        stop(f"GitHub API {method} {path} failed: {result.stderr.strip()[:300]}")
    text, _, status = result.stdout.rpartition("\n")
    if not status.startswith("2"):
        stop(f"GitHub API {method} {path} returned {status}: {text[:300]}")
    return json.loads(text) if text.strip() else None


def open_monitor_prs():
    found, page = [], 1
    while True:
        batch = api("GET", f"/pulls?state=open&base=main&per_page=100&page={page}")
        for pr in batch:
            head = pr["head"]
            # The repo is public, so a fork could use the same branch name. Only trust our own.
            same_repo = (head.get("repo") or {}).get("full_name") == REPO
            if same_repo and head["ref"].startswith(PREFIX):
                found.append(pr)
        if len(batch) < 100:
            return sorted(found, key=lambda pr: pr["number"], reverse=True)
        page += 1


def changed_files():
    """Every changed file: staged, unstaged and untracked."""
    commands = (["diff", "--name-only"], ["diff", "--name-only", "--cached"], ["ls-files", "--others", "--exclude-standard"])
    return sorted({name for command in commands for name in git(*command).stdout.splitlines()})


def watchlist(text):
    """Every (category, status) pair in the section 3 table."""
    section = re.search(r"^## 3\. .*?(?=^## 4\. )", text, re.S | re.M)
    if not section:
        stop("section 3 is missing from the snapshot")
    rows = [
        tuple(cell.strip() for cell in line.strip().strip("|").split("|")[:2])
        for line in section.group(0).splitlines() if "|" in line  # a row does not need a leading |
    ]
    return rows[2:]


def check_snapshot():
    with open(SNAPSHOT, encoding="utf-8") as handle:
        new = handle.read()
    old = git("show", f"{LAST}:{SNAPSHOT}").stdout
    if [int(n) for n in re.findall(r"^## (\d)\. ", new, re.M)] != [1, 2, 3, 4, 5, 6]:
        stop("the snapshot must keep sections 1 to 6, in order")
    if not re.search(r"^snapshot_version: \d+\s*$", new, re.M):
        stop("snapshot_version must be a whole number")
    if not re.search(r"^generated: \d{4}-\d{2}-\d{2}\s*$", new, re.M):
        stop("generated must be a date")
    if watchlist(new) != watchlist(old):
        stop("section 3 categories or statuses changed. Put them back and suggest the change in the PR "
             "description instead: they affect ProveIt's verdicts, so a person decides")


def main_version():
    found = re.search(r"^snapshot_version: (\d+)", git("show", f"origin/main:{SNAPSHOT}").stdout, re.M)
    return f"The snapshot on main is version {found.group(1) if found else 'unknown'}."


def start():
    if changed_files():
        stop("the checkout already has changes")
    if git("rev-parse", "--is-shallow-repository").stdout.strip() == "true":
        git("fetch", "--unshallow", "origin")
    git("fetch", "origin", "+refs/heads/main:refs/remotes/origin/main")
    if git("log", "--branches", "HEAD", "--not", "--remotes", "--format=%h").stdout.strip():
        stop("the checkout has commits that were never pushed")
    prs = open_monitor_prs()
    if not prs:
        branch = base = f"{PREFIX}auto-{datetime.datetime.now(datetime.timezone.utc):%Y-%m-%d}"
        suffix = 2
        while git("ls-remote", "--heads", "origin", f"refs/heads/{branch}").stdout.strip():
            branch, suffix = f"{base}-{suffix}", suffix + 1
        git("checkout", "-B", branch, "origin/main")
        git("update-ref", LAST, "HEAD")
        print(f"NEW: no open monitor PR. Working on {branch}, from main.")
        print(main_version())
        return
    pr = prs[0]
    branch = pr["head"]["ref"]
    git("fetch", "origin", f"+refs/heads/{branch}:refs/remotes/origin/{branch}")
    git("checkout", "-B", branch, f"refs/remotes/origin/{branch}")
    if git(*IDENTITY, "merge", "--no-edit", "origin/main", check=False).returncode != 0:
        git("merge", "--abort", check=False)
        stop(f"PR {pr['number']} conflicts with main. A person needs to resolve it: {pr['html_url']}")
    git("update-ref", LAST, "HEAD")
    with open(BODY_COPY, "w", encoding="utf-8") as handle:
        handle.write(pr.get("body") or "")
    print(f"CONTINUE: PR {pr['number']} is open: {pr['html_url']}")
    print(f"Working on {branch}, with main merged in. Its current description is in {BODY_COPY}.")
    print(main_version())
    if len(prs) > 1:
        print(f"NOTE: other monitor PRs are open too: {[p['number'] for p in prs[1:]]}. Say so in your report.")


def save(title, body_file):
    branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    if not branch.startswith(PREFIX):
        stop(f"on '{branch}', not a {PREFIX} branch. Run start first")
    # Checking only the end result would let a file slip into the branch's history, so make every commit here.
    if git("rev-parse", "HEAD").stdout != git("rev-parse", LAST, check=False).stdout:
        stop(f"there are commits this script did not make. Run 'git reset {LAST}', which keeps your edits, then save again")
    with open(body_file, encoding="utf-8") as handle:
        body = handle.read().strip()
    if not title.strip() or not body:
        stop("the PR needs a title and a description")
    changed = changed_files()
    if any(path != SNAPSHOT for path in changed):
        stop(f"only {SNAPSHOT} may change, but these did too: {[p for p in changed if p != SNAPSHOT]}")
    if changed:
        check_snapshot()
        git("add", SNAPSHOT)
        git(*IDENTITY, "commit", "-m", title)
        git("update-ref", LAST, "HEAD")
    if git("diff", "--quiet", "origin/main", "HEAD", check=False).returncode == 0:
        stop("nothing differs from main, so there is nothing to save")
    git("push", "origin", f"HEAD:refs/heads/{branch}")
    mine = [pr for pr in open_monitor_prs() if pr["head"]["ref"] == branch]
    if mine:
        pr = api("PATCH", f"/pulls/{mine[0]['number']}", {"title": title, "body": body})
    else:
        pr = api("POST", "/pulls", {"title": title, "body": body, "head": branch, "base": "main", "draft": True})
    api("POST", f"/issues/{pr['number']}/labels", {"labels": LABELS})  # adding a label twice is harmless
    local = git("rev-parse", "HEAD").stdout.strip()
    remote = git("ls-remote", "--heads", "origin", f"refs/heads/{branch}").stdout.split("\t")[0]
    if remote != local:
        stop(f"the push did not land: {branch} is at {remote[:7] or 'nothing'}, expected {local[:7]}")
    print(f"SAVED: {pr['html_url']} at {local[:7]}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("start")
    saver = commands.add_parser("save")
    saver.add_argument("--title", required=True)
    saver.add_argument("--body-file", required=True)
    args = parser.parse_args()
    os.chdir(git("rev-parse", "--show-toplevel").stdout.strip())
    if args.command == "start":
        start()
    else:
        save(args.title, args.body_file)


if __name__ == "__main__":
    main()
