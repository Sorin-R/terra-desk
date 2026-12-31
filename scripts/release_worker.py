#!/usr/bin/env python3
"""Run under the installation operator's systemd account, outside the web container."""
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import time
from urllib.request import Request, urlopen

API = "https://api.github.com/repos/Sorin-R/terra-desk/"
LINK = "https://github.com/Sorin-R/terra-desk/releases/tag/"
WEEK = 7 * 86400000


def version(tag):
    if not isinstance(tag, str) or not re.fullmatch(r"v(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}", tag):
        raise ValueError("Invalid version")
    return tuple(map(int, tag[1:].split(".")))


def fetch(path):
    url = API + path
    with urlopen(Request(url, headers={"Accept": "application/vnd.github+json",
                                       "User-Agent": "Terra-Desk-Updater"}), timeout=20) as r:
        if r.url != url:
            raise ValueError("Unexpected release endpoint")
        return json.loads(r.read(2000000))


def latest():
    entry = fetch("releases/latest")
    tag = entry["tag_name"]
    version(tag)
    if entry["draft"] is not False or entry["prerelease"] is not False or entry["html_url"] != LINK + tag:
        raise ValueError("Unverified release")
    sha = fetch("commits/" + tag)["sha"]
    if not re.fullmatch("[a-f0-9]{40}", sha):
        raise ValueError("Invalid revision")
    return tag, sha, (entry.get("body") or "")[:1500]


def publish(folder, state, phase):
    state["phase"] = phase
    tmp = folder / ".state"
    tmp.write_text(json.dumps(state))
    tmp.chmod(0o644)
    tmp.replace(folder / "state.json")


def take(folder, now):
    request = folder / "queue/request"
    if not request.exists():
        return {}
    try:
        with os.fdopen(os.open(request, getattr(os, "O_NOFOLLOW", 0) | os.O_RDONLY | getattr(os, "O_NONBLOCK", 0)), "rb") as f:
            attrs = os.fstat(f.fileno())
            if not stat.S_ISREG(attrs.st_mode) or attrs.st_size > 512:
                return {}
            action = json.loads(f.read(513))
        if (isinstance(action, dict) and action.get("op") in ("install", "check")
                and isinstance(action.get("issued"), int) and 0 <= now - action["issued"] <= 120000
                and re.fullmatch("[0-9a-f-]{36}", str(action.get("id")))):
            return action
    except (ValueError, OSError):
        pass
    finally:
        request.unlink(missing_ok=True)
    return {}


def cycle(folder, current, now, install):
    version(current)
    statefile = folder / "state.json"
    state = json.loads(statefile.read_text()) if statefile.exists() else dict(
        checked=0, tag=None, commit=None, notes="", phase="idle", request="", version=current)
    action = take(folder, now)
    if state["phase"] == "installing":
        publish(folder, state, "failed")
        return
    if not action and state["version"] == current and state["phase"] != "checking":
        retry = folder / "retry"
        if retry.exists():
            if now < int(retry.read_text()):
                return
        elif state["checked"] and 0 <= now - state["checked"] < WEEK:
            return
    if action:
        state["request"] = action["id"]
    approved = action.get("op") == "install"
    state["version"] = current
    previous = (state["tag"], state["commit"])
    publish(folder, state, "checking")
    try:
        tag, sha, notes = latest()
    except Exception:
        (folder / "retry").write_text(str(now + 6 * 3600000))
        publish(folder, state, "error")
        return
    (folder / "retry").unlink(missing_ok=True)
    state.update(tag=tag, commit=sha, notes=notes, checked=now)
    if not approved:
        publish(folder, state, "idle")
        return
    if (previous != (tag, sha) or action.get("tag") != tag or action.get("commit") != sha
            or version(tag) <= version(current)):
        publish(folder, state, "blocked")
        return
    publish(folder, state, "installing")
    result = install(tag, sha)
    if result == 0:
        state["version"] = tag
    publish(folder, state, {0: "installed", 20: "restored", 21: "failed"}.get(result, "blocked"))


if __name__ == "__main__":
    import fcntl
    os.umask(0o077)
    root = Path(os.environ["DESK_UPDATE_DIR"])
    with (root / ".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        cycle(root, "v" + json.loads(Path("package.json").read_text())["version"],
              int(time.time() * 1000),
              lambda tag, sha: subprocess.run(["bash", "scripts/install-update.sh", tag, sha]).returncode)
