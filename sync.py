#!/usr/bin/env python3
"""Sync live GitHub PRs and issues for allowlisted NeoLab repos into Renstead's catalog."""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import tempfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
REPOS_FILE = DATA_DIR / "repos.json"
OVERRIDES_FILE = DATA_DIR / "overrides.json"
ADOPTIONS_FILE = DATA_DIR / "adoptions.json"
STACK_FILE = DATA_DIR / "stack.json"
CATALOG_FILE = DATA_DIR / "catalog.json"
DEFAULT_ACCOUNT = "mettavector"


def atomic_write_json(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    except Exception:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def load_json(path: Path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def run_gh(args: list[str]) -> str:
    proc = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=60)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or f"gh {' '.join(args)} failed")
    return proc.stdout


def extract_section(body: str, headings: tuple[str, ...]) -> str:
    if not body:
        return ""
    lines = body.splitlines()
    capture = False
    collected = []
    pat = re.compile(r"^#{1,4}\s+(" + "|".join(re.escape(h) for h in headings) + r")\b", re.I)
    for line in lines:
        if pat.match(line.strip()):
            capture = True
            continue
        if capture:
            if re.match(r"^#{1,4}\s+\S", line.strip()) or line.strip() == "---":
                break
            cleaned = line.strip()
            if cleaned and not cleaned.lower().startswith(("this pr was written in part", "this issue was prepared")):
                collected.append(re.sub(r"^[-*]\s+", "", cleaned))
            if len(" ".join(collected)) >= 260:
                break
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", " ".join(collected))
    text = re.sub(r"`([^`]+)`", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > 280:
        text = text[:277].rstrip(" ,;:") + "…"
    return text


def first_paragraph(body: str) -> str:
    if not body:
        return ""
    for raw in body.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("---") or line.startswith("```"):
            continue
        if line.lower().startswith(("this pr was written", "this issue was prepared")):
            continue
        line = re.sub(r"^[-*]\s+", "", line)
        line = re.sub(r"\*\*(.*?)\*\*", r"\1", line)
        line = re.sub(r"`([^`]+)`", r"\1", line)
        line = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", line)
        line = re.sub(r"\s+", " ", line).strip()
        if len(line) > 20:
            return line[:220].rstrip(" ,;:") + ("…" if len(line) > 220 else "")
    return ""


def normalize_state(raw_state: str) -> str:
    s = (raw_state or "").upper()
    if s == "MERGED":
        return "MERGED"
    if s == "CLOSED":
        return "CLOSED"
    return "OPEN"


def build_heatmap_365(items: list[dict], today: dt.date) -> dict:
    start = today - dt.timedelta(days=364)
    by_day = defaultdict(lambda: {"prs": 0, "issues": 0, "merged": 0, "total": 0})
    for it in items:
        created = (it.get("createdAt") or "")[:10]
        if not created:
            continue
        try:
            d = dt.date.fromisoformat(created)
        except ValueError:
            continue
        if start <= d <= today:
            bucket = by_day[created]
            if it["type"] == "PR":
                bucket["prs"] += 1
                if it["state"] == "MERGED":
                    bucket["merged"] += 1
            else:
                bucket["issues"] += 1
            bucket["total"] += 1

    days = []
    max_total = 0
    total_events = 0
    active_days = 0
    for offset in range(365):
        day = start + dt.timedelta(days=offset)
        iso = day.isoformat()
        b = by_day.get(iso)
        if b:
            rec = {"date": iso, **b}
            max_total = max(max_total, b["total"])
            total_events += b["total"]
            active_days += 1
        else:
            rec = {"date": iso, "prs": 0, "issues": 0, "merged": 0, "total": 0}
        days.append(rec)

    for rec in days:
        t = rec["total"]
        if t == 0:
            lvl = 0
        elif max_total <= 1:
            lvl = 4
        elif t <= max(1, max_total * 0.25):
            lvl = 1
        elif t <= max(2, max_total * 0.50):
            lvl = 2
        elif t <= max(3, max_total * 0.75):
            lvl = 3
        else:
            lvl = 4
        rec["level"] = lvl

    return {
        "startDate": start.isoformat(),
        "endDate": today.isoformat(),
        "totalContributions": total_events,
        "activeDays": active_days,
        "maxPerDay": max_total,
        "days": days,
    }


def fetch_github_items(account: str, allowed_repos: set[str]) -> list[dict]:
    """Fetch PRs and issues strictly for allowlisted NeoLab repositories."""
    pr_fields = "repository,number,title,url,state,createdAt,updatedAt,closedAt,body,labels,isDraft"
    issue_fields = "repository,number,title,url,state,createdAt,updatedAt,closedAt,body,labels"
    dedup = {}
    allowed_lower = {r.lower() for r in allowed_repos}

    for kind, state, fields in (
        ("PR", "open", pr_fields),
        ("PR", "closed", pr_fields),
        ("Issue", "open", issue_fields),
        ("Issue", "closed", issue_fields),
    ):
        sub = "prs" if kind == "PR" else "issues"
        rows = json.loads(run_gh([
            "search", sub, "--author", account, "--state", state, "--limit", "100", "--json", fields
        ]))
        for row in rows:
            repo_name = row["repository"]["nameWithOwner"]
            if repo_name.lower() not in allowed_lower:
                continue
            row["_type"] = kind
            dedup[row["url"]] = row

    return list(dedup.values())


def build_catalog(
    raw_items: list[dict],
    repos_meta: dict,
    overrides: dict,
    adoptions: list[dict],
    stack: dict | None = None,
    account: str = DEFAULT_ACCOUNT,
) -> dict:
    now = dt.datetime.now(dt.timezone.utc)
    today = now.astimezone(dt.timezone(dt.timedelta(hours=-8))).date()
    allowed_map = {k.lower(): k for k in repos_meta}

    items = []
    for r in raw_items:
        repo_key = allowed_map.get(r["repository"]["nameWithOwner"].lower())
        if not repo_key:
            continue
        rmeta = repos_meta[repo_key]
        url = r["url"]
        ov = overrides.get(url, {})
        kind = r["_type"]
        state = normalize_state(r.get("state", "OPEN"))
        body = r.get("body") or ""

        benefit = (
            ov.get("benefit")
            or extract_section(body, ("Impact", "Why this matters", "Summary", "Problem"))
            or first_paragraph(body)
            or r["title"]
        )
        verification = (
            ov.get("verificationSummary")
            or extract_section(body, ("Verification", "Testing", "Checks"))
            or ""
        )
        labels = [lb["name"] for lb in (r.get("labels") or []) if isinstance(lb, dict) and lb.get("name")]

        items.append({
            "id": f"{repo_key}#{r['number']}",
            "repo": repo_key,
            "number": int(r["number"]),
            "type": kind,
            "state": state,
            "isDraft": bool(r.get("isDraft", False)),
            "title": r["title"],
            "url": url,
            "createdAt": r.get("createdAt") or "",
            "updatedAt": r.get("updatedAt") or "",
            "closedAt": r.get("closedAt") or "",
            "labels": labels,
            "category": rmeta.get("category", "Nephrology"),
            "benefit": benefit,
            "repoPurpose": ov.get("repoPurpose") or rmeta.get("purpose", ""),
            "nephrologyImpact": ov.get("nephrologyImpact") or rmeta.get("nephrologyImpact", ""),
            "verificationSummary": verification,
            "impactMetric": ov.get("impactMetric", ""),
            "featured": bool(ov.get("featured", False)),
            "bodyExcerpt": first_paragraph(body),
        })

    items.sort(key=lambda x: x["createdAt"], reverse=True)

    featured = [x for x in items if x["featured"]][:3]
    if len(featured) < 3:
        for cand in items:
            if cand["type"] == "PR" and cand not in featured:
                featured.append(cand)
            if len(featured) == 3:
                break

    stats = {
        "openPRs": sum(1 for x in items if x["type"] == "PR" and x["state"] == "OPEN"),
        "mergedPRs": sum(1 for x in items if x["type"] == "PR" and x["state"] == "MERGED"),
        "adoptions": len(adoptions),
        "openIssues": sum(1 for x in items if x["type"] == "Issue" and x["state"] == "OPEN"),
        "reposImproved": len({x["repo"] for x in items}),
        "total": len(items),
    }

    return {
        "app": "Renstead",
        "account": account,
        "generatedAt": now.isoformat(),
        "stats": stats,
        "adoptions": adoptions,
        "stack": stack or {},
        "heatmap365": build_heatmap_365(items, today),
        "featuredUrls": [x["url"] for x in featured],
        "repos": repos_meta,
        "items": items,
    }


def sync_live(account: str = DEFAULT_ACCOUNT) -> dict:
    repos_meta = load_json(REPOS_FILE, {})
    overrides = load_json(OVERRIDES_FILE, {})
    adoptions = load_json(ADOPTIONS_FILE, [])
    stack = load_json(STACK_FILE, {})
    raw_items = fetch_github_items(account, set(repos_meta.keys()))
    catalog = build_catalog(raw_items, repos_meta, overrides, adoptions, stack=stack, account=account)
    atomic_write_json(CATALOG_FILE, catalog)
    return catalog


def set_featured(url: str, on: bool) -> dict:
    overrides = load_json(OVERRIDES_FILE, {})
    catalog = load_json(CATALOG_FILE, {})
    known_urls = {it["url"] for it in catalog.get("items", [])}
    if url not in known_urls:
        raise ValueError("Unknown contribution URL")
    entry = dict(overrides.get(url, {}))
    entry["featured"] = bool(on)
    overrides[url] = entry
    atomic_write_json(OVERRIDES_FILE, overrides)

    for it in catalog["items"]:
        if it["url"] == url:
            it["featured"] = bool(on)
    featured = [x for x in catalog["items"] if x["featured"]][:3]
    if len(featured) < 3:
        for cand in catalog["items"]:
            if cand["type"] == "PR" and cand not in featured:
                featured.append(cand)
            if len(featured) == 3:
                break
    catalog["featuredUrls"] = [x["url"] for x in featured]
    atomic_write_json(CATALOG_FILE, catalog)
    return catalog


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync and manage Renstead's NeoLab contribution catalog.")
    sub = parser.add_subparsers(dest="cmd")

    s_sync = sub.add_parser("sync", help="Fetch live GitHub PRs and issues for allowlisted NeoLab repos")
    s_sync.add_argument("--account", default=DEFAULT_ACCOUNT)

    s_feat = sub.add_parser("feature", help="Pin or unpin a contribution in Featured Wins")
    s_feat.add_argument("url")
    s_feat.add_argument("--off", action="store_true")

    s_ann = sub.add_parser("annotate", help="Add or update curated metadata for a PR/issue")
    s_ann.add_argument("url")
    s_ann.add_argument("--benefit")
    s_ann.add_argument("--metric")
    s_ann.add_argument("--verification")
    s_ann.add_argument("--featured", choices=("true", "false"))

    args = parser.parse_args()
    cmd = args.cmd or "sync"
    if cmd == "sync":
        cat = sync_live(getattr(args, "account", DEFAULT_ACCOUNT))
        print(json.dumps({"synced": len(cat["items"]), "stats": cat["stats"]}, indent=2))
    elif cmd == "feature":
        cat = set_featured(args.url, not args.off)
        print(json.dumps({"featuredUrls": cat["featuredUrls"]}, indent=2))
    elif cmd == "annotate":
        overrides = load_json(OVERRIDES_FILE, {})
        entry = dict(overrides.get(args.url, {}))
        if args.benefit is not None:
            entry["benefit"] = args.benefit
        if args.metric is not None:
            entry["impactMetric"] = args.metric
        if args.verification is not None:
            entry["verificationSummary"] = args.verification
        if args.featured is not None:
            entry["featured"] = args.featured == "true"
        overrides[args.url] = entry
        atomic_write_json(OVERRIDES_FILE, overrides)
        print(json.dumps({args.url: entry}, indent=2))


if __name__ == "__main__":
    main()
