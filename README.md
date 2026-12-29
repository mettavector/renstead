# Renstead

**Renstead** is the open-source contribution showcase for a computational nephrology NeoLab—tracking verified pull requests, issues, and upstream adoptions across kidney simulation, transport physics, hemodynamics, and kidney care access repositories.

## Scope

`sync.py` enforces a strict repository allowlist defined in `data/repos.json`. Only pull requests and issues belonging to those computational nephrology and biomedical simulation repositories are included in the catalog and published site.

## Run locally

```sh
python3 sync.py          # Sync live GitHub PRs & issues for allowlisted NeoLab repos
python3 server.py        # Serve locally at http://127.0.0.1:8766
```

## Curate metadata & Featured Wins

```sh
python3 sync.py annotate <PR_OR_ISSUE_URL> --benefit "..." --metric "..."
python3 sync.py feature <PR_OR_ISSUE_URL>          # Pin to Featured Wins
python3 sync.py feature <PR_OR_ISSUE_URL> --off    # Unpin
```

You can also click **Refresh GitHub** or **Pin / Unpin Featured Win** inside the local web app; those controls are automatically hidden in static builds.

## Build & deploy statically

```sh
python3 build_static.py  # or: npm run build
```

Writes a self-contained static bundle (`index.html`, `styles.css`, `app.js`, `catalog.json`, `.nojekyll`) to `docs/` for GitHub Pages (`main` branch, `/docs` folder).

For automated daily GitHub Actions syncing without local runs, copy `scripts/deploy-pages.workflow.yml` into `.github/workflows/deploy-pages.yml` (requires GitHub `workflow` scope or adding via the GitHub web UI) and switch Pages source to **GitHub Actions**.

## Test

```sh
python3 -B -m unittest discover -s . -p 'test_*.py' -v
```
