import datetime as dt
import json
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer

import build_static
import server
import sync


class RensteadTests(unittest.TestCase):
    def test_heatmap_365(self):
        today = dt.date(2026, 12, 29)
        items = [
            {"type": "PR", "state": "OPEN", "createdAt": "2026-12-29T10:00:00Z"},
            {"type": "PR", "state": "MERGED", "createdAt": "2026-12-29T11:00:00Z"},
            {"type": "Issue", "state": "OPEN", "createdAt": "2026-12-28T10:00:00Z"},
        ]
        hm = sync.build_heatmap_365(items, today)
        self.assertEqual(len(hm["days"]), 365)
        self.assertEqual(hm["totalContributions"], 3)
        self.assertEqual(hm["activeDays"], 2)
        last = hm["days"][-1]
        self.assertEqual(last["date"], "2026-12-29")
        self.assertEqual(last["prs"], 2)
        self.assertEqual(last["merged"], 1)
        self.assertEqual(last["issues"], 0)

    def test_strict_neolab_allowlist_excludes_other_repos(self):
        repos = {
            "iNephron/BondGraph_PCT": {
                "category": "Kidney Simulation",
                "purpose": "PCT model",
                "nephrologyImpact": "Kidney transport",
            }
        }
        raw = [
            {
                "_type": "PR",
                "repository": {"nameWithOwner": "iNephron/BondGraph_PCT"},
                "number": 1,
                "title": "Fix flux",
                "url": "https://github.com/iNephron/BondGraph_PCT/pull/1",
                "state": "OPEN",
                "createdAt": "2026-12-29T10:00:00Z",
                "updatedAt": "2026-12-29T10:00:00Z",
                "body": "",
                "labels": [],
            },
            {
                "_type": "PR",
                "repository": {"nameWithOwner": "unrelated/private-hobby"},
                "number": 99,
                "title": "Unrelated PR",
                "url": "https://github.com/unrelated/private-hobby/pull/99",
                "state": "OPEN",
                "createdAt": "2026-12-29T10:00:00Z",
                "updatedAt": "2026-12-29T10:00:00Z",
                "body": "",
                "labels": [],
            },
        ]
        cat = sync.build_catalog(raw, repos, {}, [])
        self.assertEqual(len(cat["items"]), 1)
        self.assertEqual(cat["items"][0]["repo"], "iNephron/BondGraph_PCT")

    def test_extract_impact_section(self):
        body = "## Summary\nStuff.\n\n## Impact\n- **Before:** broken\n- **After:** fixed\n\n---\nThis PR was written in part with the assistance of generative AI."
        got = sync.extract_section(body, ("Impact", "Why this matters"))
        self.assertIn("Before: broken", got)
        self.assertIn("After: fixed", got)
        self.assertNotIn("generative AI", got)

    def test_catalog_contains_only_allowlisted_repos(self):
        repos = sync.load_json(sync.REPOS_FILE, {})
        cat = sync.load_json(sync.CATALOG_FILE, {})
        self.assertEqual(cat["app"], "Renstead")
        self.assertEqual(len(cat["heatmap365"]["days"]), 365)
        self.assertGreaterEqual(cat["stats"]["openPRs"], 13)
        self.assertEqual(len(cat["featuredUrls"]), 3)
        self.assertIn("stack", cat)
        tracks = {t["id"]: t for t in cat["stack"]["tracks"]}
        self.assertEqual(set(tracks.keys()), {"kidney", "dialysis", "bioartificial"})
        self.assertEqual(len(tracks["kidney"]["stages"]), 5)
        self.assertEqual(len(tracks["dialysis"]["stages"]), 5)
        self.assertEqual(len(tracks["bioartificial"]["stages"]), 5)
        self.assertEqual(len(cat["stack"]["whitespaces"]), 3)
        for track in tracks.values():
            for stage in track["stages"]:
                self.assertNotIn("candidateRepos", stage)
                self.assertGreater(len(stage.get("activeRepos", [])), 0)
                for repo in stage.get("activeRepos", []):
                    self.assertIn(repo, repos)
        for it in cat["items"]:
            self.assertIn(it["repo"], repos)
            self.assertTrue(it["benefit"], it["url"])
            self.assertTrue(it["repoPurpose"], it["url"])
            self.assertTrue(it["nephrologyImpact"], it["url"])

    def test_static_build_and_local_server(self):
        dist = build_static.build()
        self.assertTrue((dist / "index.html").is_file())
        self.assertTrue((dist / "favicon.svg").is_file())
        self.assertTrue((dist / "scene3d.bundle.js").is_file())
        self.assertTrue((dist / "catalog.json").is_file())
        self.assertTrue((dist / ".nojekyll").is_file())
        static_cat = json.loads((dist / "catalog.json").read_text(encoding="utf-8"))
        self.assertFalse(static_cat["localMode"])
        self.assertIn("stack", static_cat)

        head_gtm, body_gtm = build_static.render_gtm_snippets("GTM-AB12CD")
        self.assertIn("https://www.googletagmanager.com/gtm.js?id=", head_gtm)
        self.assertIn("GTM-AB12CD", head_gtm)
        self.assertIn("https://www.googletagmanager.com/ns.html?id=GTM-AB12CD", body_gtm)
        self.assertEqual(build_static.render_gtm_snippets(""), ("", ""))
        self.assertEqual(build_static.render_gtm_snippets("bad-id"), ("", ""))

        orig_port = server.PORT
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.RensteadHandler)
        port = httpd.server_address[1]
        server.PORT = port
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/catalog") as r:
                self.assertEqual(r.status, 200)
                data = json.loads(r.read().decode("utf-8"))
                self.assertTrue(data["localMode"])
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/") as r:
                self.assertEqual(r.status, 200)
                html = r.read().decode("utf-8")
                self.assertIn("Renstead", html)
                self.assertIn("scene3d.bundle.js", html)
                self.assertIn("favicon.svg", html)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/favicon.svg") as r:
                self.assertEqual(r.status, 200)
                self.assertIn("svg", r.headers.get("Content-Type", "").lower())
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/styles.css") as r:
                self.assertEqual(r.status, 200)
                self.assertIn("[hidden] { display: none !important; }", r.read().decode("utf-8"))
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/scene3d.bundle.js") as r:
                self.assertEqual(r.status, 200)
                self.assertIn("javascript", r.headers.get("Content-Type", "").lower())
                self.assertGreater(len(r.read()), 10000)
        finally:
            httpd.shutdown()
            httpd.server_close()
            server.PORT = orig_port


if __name__ == "__main__":
    unittest.main()
