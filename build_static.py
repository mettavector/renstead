#!/usr/bin/env python3
"""Build a self-contained static deploy bundle in docs/ for GitHub Pages, Vercel, or Cloudflare Pages."""
import json
import shutil
from pathlib import Path

import sync

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
DIST_DIR = ROOT / "docs"


def build() -> Path:
    if not sync.CATALOG_FILE.exists():
        raise FileNotFoundError("Run `python3 sync.py` before building static bundle.")
    if DIST_DIR.exists():
        shutil.rmtree(DIST_DIR)
    shutil.copytree(WEB_DIR, DIST_DIR)
    catalog = sync.load_json(sync.CATALOG_FILE, {})
    catalog["localMode"] = False
    (DIST_DIR / "catalog.json").write_text(
        json.dumps(catalog, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    (DIST_DIR / ".nojekyll").write_text("", encoding="utf-8")
    return DIST_DIR


if __name__ == "__main__":
    out = build()
    print(f"Static bundle written to {out}")
