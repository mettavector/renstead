#!/usr/bin/env python3
"""Build a self-contained static deploy bundle in docs/ for GitHub Pages, Vercel, or Cloudflare Pages."""
import json
import os
import re
import shutil
from pathlib import Path

import sync

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
DIST_DIR = ROOT / "docs"
SITE_FILE = ROOT / "data" / "site.json"
GTM_RE = re.compile(r"^GTM-[A-Z0-9]{4,12}$")


def resolve_gtm_id(override: str | None = None) -> str:
    raw = override if override is not None else os.environ.get("RENSTEAD_GTM_ID")
    if raw is None:
        raw = sync.load_json(SITE_FILE, {}).get("gtmId", "")
    cid = str(raw or "").strip().upper()
    return cid if GTM_RE.match(cid) else ""


def render_gtm_snippets(gtm_id: str) -> tuple[str, str]:
    cid = resolve_gtm_id(gtm_id)
    if not cid:
        return "", ""
    head = (
        f"<!-- Google Tag Manager -->\n"
        f"  <script>(function(w,d,s,l,i){{w[l]=w[l]||[];w[l].push({{'gtm.start':\n"
        f"  new Date().getTime(),event:'gtm.js'}});var f=d.getElementsByTagName(s)[0],\n"
        f"  j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=\n"
        f"  'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);\n"
        f"  }})(window,document,'script','dataLayer','{cid}');</script>\n"
        f"  <!-- End Google Tag Manager -->"
    )
    body = (
        f"<!-- Google Tag Manager (noscript) -->\n"
        f"  <noscript><iframe src=\"https://www.googletagmanager.com/ns.html?id={cid}\"\n"
        f"  height=\"0\" width=\"0\" style=\"display:none;visibility:hidden\"></iframe></noscript>\n"
        f"  <!-- End Google Tag Manager (noscript) -->"
    )
    return head, body


def build(gtm_id: str | None = None) -> Path:
    if not sync.CATALOG_FILE.exists():
        raise FileNotFoundError("Run `python3 sync.py` before building static bundle.")
    if DIST_DIR.exists():
        shutil.rmtree(DIST_DIR)
    shutil.copytree(WEB_DIR, DIST_DIR)
    head_gtm, body_gtm = render_gtm_snippets(resolve_gtm_id(gtm_id))
    idx_path = DIST_DIR / "index.html"
    html = idx_path.read_text(encoding="utf-8")
    html = html.replace("<!-- GTM_HEAD -->", head_gtm).replace("<!-- GTM_BODY -->", body_gtm)
    idx_path.write_text(html, encoding="utf-8")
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
