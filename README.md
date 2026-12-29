# Renstead

**Renstead** is the open-source contribution showcase for a computational nephrology NeoLab—tracking verified pull requests, issues, and upstream adoptions across kidney simulation, transport physics, hemodynamics, and kidney care access repositories.

## Scope & 3D Stack Atlas

`sync.py` enforces a strict repository allowlist defined in `data/repos.json`. Only pull requests and issues belonging to those computational nephrology and biomedical simulation repositories are included in the catalog and published site.

`data/stack.json` maps the **Biological Nephron**, **Hemodialysis Circuit**, and **Bioartificial & Miniaturized Kidney** simulation chains across active Renstead repos, adopted candidate SOTA repos, and under-modeled open research whitespaces, rendered interactively via `src/scene3d.mjs` (pre-bundled locally into `web/scene3d.bundle.js` with `npm run build:3d` so CI stays fast and Python-only).

Optional Google Tag Manager tracking can be enabled for static builds by setting `gtmId` (`GTM-XXXXXXX`) in `data/site.json` (or via `RENSTEAD_GTM_ID`); local development never loads GTM.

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

Writes a self-contained static bundle (`index.html`, `styles.css`, `app.js`, `scene3d.bundle.js`, `catalog.json`, `.nojekyll`) to `docs/`.

GitHub Pages is deployed automatically by `.github/workflows/deploy-pages.yml` on every push to `main`, via manual dispatch, and on a deterministic daily schedule (`14:00 UTC`), running `sync.py`, `build_static.py`, and the unit tests with `GITHUB_TOKEN`.

## Test

```sh
python3 -B -m unittest discover -s . -p 'test_*.py' -v
```
