const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let catalog = null;
const state = {
  status: "OPEN",  // 'OPEN' | 'MERGED' | 'ALL'
  type: "ALL",     // 'ALL' | 'PR' | 'Issue'
  repo: "",
  query: "",
  selectedDate: "",
  selectedUrl: "",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function fmtDayIso(isoDay) {
  const [y, m, d] = isoDay.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function stateBadge(st) {
  const cls = st === "MERGED" ? "badge-merged" : st === "CLOSED" ? "badge-closed" : "badge-open";
  const label = st === "MERGED" ? "Merged" : st === "CLOSED" ? "Closed" : "Open";
  return `<span class="badge ${cls}">${label}</span>`;
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("renstead-theme", theme);
  $("#themeLabel").textContent = theme === "dark" ? "Light" : "Dark";
  $("#themeIcon").textContent = theme === "dark" ? "☀" : "◐";
}

function initTheme() {
  const saved = localStorage.getItem("renstead-theme");
  applyTheme(saved === "light" ? "light" : "dark");
  $("#themeToggle").onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  };
}

function showStatus(msg, isError = false) {
  const el = $("#statusBanner");
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = msg;
  el.style.borderColor = isError ? "var(--clay)" : "";
}

async function fetchCatalog() {
  // Try local Python API first; fall back seamlessly to static ./catalog.json for deployed bundles
  try {
    const res = await fetch("/api/catalog", { cache: "no-store" });
    if (res.ok) return await res.json();
  } catch (_) {}
  const res = await fetch("./catalog.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Unable to load Renstead catalog.");
  return await res.json();
}

function renderKPIs() {
  const s = catalog.stats;
  const kpis = [
    { val: s.openPRs, label: "Open PRs", accent: true },
    { val: (s.mergedPRs || 0) + (s.adoptions || 0), label: "Merged & Adopted Upstream", accent: false },
    { val: s.reposImproved, label: "Kidney & Transport Repos", accent: true },
    { val: s.openIssues, label: "Open Issues", accent: false },
  ];
  $("#kpiGrid").innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi">
        <div class="kpi-val ${k.accent ? "accent" : ""}">${k.val}</div>
        <div class="kpi-label">${esc(k.label)}</div>
      </div>`
    )
    .join("");
}

function renderHeatmap() {
  const hm = catalog.heatmap365;
  $("#heatmapSummary").textContent =
    `${hm.totalContributions} NeoLab PRs & issues across ${hm.activeDays} active days (${fmtDayIso(hm.startDate)} – ${fmtDayIso(hm.endDate)})`;

  // Pad start to Sunday so rows align with Sun..Sat
  const [sy, sm, sd] = hm.startDate.split("-").map(Number);
  const startDow = new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (const d of hm.days) cells.push(d);

  // Month labels positioned at first column containing a new month,
  // enforcing a >= 2-column gap (skipping a tiny leading partial week like Dec 30-31 before Jan)
  const weeks = Math.ceil(cells.length / 7);
  const monthCols = new Array(weeks).fill("");
  let lastMonth = -1;
  let lastLabelCol = -99;
  for (let w = 0; w < weeks; w++) {
    for (let r = 0; r < 7; r++) {
      const c = cells[w * 7 + r];
      if (!c) continue;
      const m = Number(c.date.slice(5, 7)) - 1;
      if (m !== lastMonth) {
        // If column 0 only has a few trailing days and column 1 starts the next month, skip col 0 label
        const nextColFirst = cells[(w + 1) * 7];
        const nextMonth = nextColFirst ? Number(nextColFirst.date.slice(5, 7)) - 1 : m;
        if (w === 0 && nextMonth !== m) {
          lastMonth = m;
        } else if (w - lastLabelCol >= 3) {
          monthCols[w] = MONTHS[m];
          lastLabelCol = w;
          lastMonth = m;
        } else {
          lastMonth = m;
        }
      }
      break;
    }
  }
  const monthsEl = $("#heatmapMonths");
  monthsEl.style.gridTemplateColumns = `27px repeat(${weeks}, 13px)`;
  monthsEl.innerHTML = `<span></span>` + monthCols.map((m) => `<span>${m}</span>`).join("");

  const gridEl = $("#heatmapGrid");
  gridEl.innerHTML = cells
    .map((c) => {
      if (!c) return `<span class="cell pad" aria-hidden="true"></span>`;
      const sel = state.selectedDate === c.date ? "selected-day" : "";
      const summary = `${c.prs} PR${c.prs === 1 ? "" : "s"}, ${c.issues} issue${c.issues === 1 ? "" : "s"}${c.merged ? `, ${c.merged} merged` : ""}`;
      return `<button type="button" class="cell lvl-${c.level} ${sel}"
        data-date="${c.date}" data-prs="${c.prs}" data-issues="${c.issues}" data-merged="${c.merged}" data-total="${c.total}"
        aria-label="${fmtDayIso(c.date)}: ${summary}"></button>`;
    })
    .join("");

  const clearBtn = $("#clearDateBtn");
  if (state.selectedDate) {
    clearBtn.hidden = false;
    clearBtn.textContent = `Date: ${state.selectedDate} ×`;
  } else {
    clearBtn.hidden = true;
  }
}

function renderFeatured() {
  const byUrl = new Map(catalog.items.map((it) => [it.url, it]));
  const wins = (catalog.featuredUrls || []).map((u) => byUrl.get(u)).filter(Boolean);
  $("#featuredGrid").innerHTML = wins
    .map(
      (it) => `
      <article class="win-card" data-open-url="${esc(it.url)}" tabindex="0" role="button">
        <div class="win-top">
          <span class="repo-ref" title="${esc(it.repo)} #${it.number}">${esc(it.repo)} #${it.number}</span>
          ${stateBadge(it.state)}
        </div>
        <div class="win-title">${esc(it.title)}</div>
        ${it.impactMetric ? `<div class="win-metric">${esc(it.impactMetric)}</div>` : ""}
        <div class="win-benefit">${esc(it.benefit)}</div>
        <div class="win-foot">
          <span>${esc(it.category)}</span>
          <span style="display:inline-flex;align-items:center;gap:6px">
            <span>Nephrology</span>
            <button type="button" class="info-btn" data-nephro-url="${esc(it.url)}" aria-label="How ${esc(it.repo)} helps nephrology">i</button>
          </span>
        </div>
      </article>`
    )
    .join("");
}

function updateRepoFilterOptions() {
  const repos = [...new Set(catalog.items.map((it) => it.repo))].sort((a, b) => a.localeCompare(b));
  const sel = $("#repoFilter");
  const prev = state.repo;
  sel.innerHTML =
    `<option value="">All repositories (${repos.length})</option>` +
    repos.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("");
  if (repos.includes(prev)) {
    sel.value = prev;
  } else {
    state.repo = "";
    sel.value = "";
  }
}

function filteredItems() {
  const q = state.query.trim().toLowerCase();
  return catalog.items.filter((it) => {
    if (state.status !== "ALL" && it.state !== state.status) return false;
    if (state.type !== "ALL" && it.type !== state.type) return false;
    if (state.repo && it.repo !== state.repo) return false;
    if (state.selectedDate && (it.createdAt || "").slice(0, 10) !== state.selectedDate) return false;
    if (q) {
      const hay = [it.repo, "#" + it.number, it.title, it.benefit, it.repoPurpose, it.nephrologyImpact, it.category].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderTable() {
  $("#stateOpenCount").textContent = catalog.items.filter((it) => it.state === "OPEN").length;
  $("#stateMergedCount").textContent = catalog.items.filter((it) => it.state === "MERGED").length;
  $("#stateAllCount").textContent = catalog.items.length;

  const list = filteredItems();
  const statusLabel = state.status === "ALL" ? "all states" : state.status.toLowerCase();
  $("#tableCount").textContent = `Showing ${list.length} contribution${list.length === 1 ? "" : "s"} · ${statusLabel}`;

  const body = $("#tableBody");
  const empty = $("#emptyState");
  if (!list.length) {
    body.innerHTML = "";
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  body.innerHTML = list
    .map(
      (it) => `
      <tr data-open-url="${esc(it.url)}">
        <td class="col-item">
          <div class="item-meta">
            <span class="repo-ref" title="${esc(it.repo)} #${it.number}">${esc(it.repo)} #${it.number}</span>
          </div>
          <div class="item-title">${esc(it.title)}</div>
          <div class="item-tags">
            ${stateBadge(it.state)}
            <span class="badge badge-type">${esc(it.type)}</span>
          </div>
        </td>
        <td class="col-benefit">
          <div class="cell-text">${esc(it.benefit)}</div>
        </td>
        <td class="col-purpose">
          <div class="purpose-wrap">
            <div class="purpose-text">${esc(it.repoPurpose)}</div>
            <button type="button" class="info-btn" data-nephro-url="${esc(it.url)}" aria-label="How ${esc(it.repo)} helps nephrology">i</button>
          </div>
        </td>
        <td class="col-date">
          <div class="date-cell">
            <span>${fmtDate(it.createdAt)}</span>
            <a class="gh-link" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-stop-row>GitHub ↗</a>
          </div>
        </td>
      </tr>`
    )
    .join("");
}

function openDrawer(url) {
  const it = catalog.items.find((x) => x.url === url);
  if (!it) return;
  state.selectedUrl = url;
  const isPinned = (catalog.featuredUrls || []).includes(it.url) && it.featured;
  const pinBtn =
    catalog.localMode
      ? `<button class="btn" id="pinToggleBtn">${isPinned ? "★ Unpin Featured Win" : "☆ Pin to Featured Wins"}</button>`
      : "";

  $("#drawerContent").innerHTML = `
    <div class="drawer-top">
      <span class="repo-ref" style="font-size:12px" title="${esc(it.repo)} #${it.number}">${esc(it.repo)} #${it.number}</span>
      <button class="btn btn-subtle" id="closeDrawerBtn" aria-label="Close details">Close ✕</button>
    </div>
    <div>
      <div class="item-tags">
        ${stateBadge(it.state)}
        <span class="badge badge-type">${esc(it.type)}</span>
        <span class="badge badge-type">${esc(it.category)}</span>
      </div>
      <h2 class="drawer-title">${esc(it.title)}</h2>
    </div>
    ${it.impactMetric ? `<div class="win-metric">${esc(it.impactMetric)}</div>` : ""}
    <div class="drawer-actions">
      <a class="btn btn-primary" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Open on GitHub ↗</a>
      ${pinBtn}
    </div>
    <div class="detail-box">
      <div class="detail-label">Benefit to the Repository</div>
      <div class="detail-body">${esc(it.benefit)}</div>
    </div>
    <div class="detail-box">
      <div class="detail-label">Purpose of ${esc(it.repo)}</div>
      <div class="detail-body">${esc(it.repoPurpose)}</div>
    </div>
    <div class="detail-box nephro">
      <div class="detail-label">How This Repo Helps Nephrology</div>
      <div class="detail-body">${esc(it.nephrologyImpact)}</div>
    </div>
    ${
      it.verificationSummary || it.bodyExcerpt
        ? `<details class="tech-details">
            <summary>Technical Verification &amp; Context</summary>
            ${it.verificationSummary ? `<p><strong>Verification:</strong> ${esc(it.verificationSummary)}</p>` : ""}
            ${it.bodyExcerpt ? `<p><strong>PR / Issue summary:</strong> ${esc(it.bodyExcerpt)}</p>` : ""}
          </details>`
        : ""
    }
    <div class="meta-list">
      <div><strong>Opened</strong>${fmtDate(it.createdAt)}</div>
      <div><strong>Last Updated</strong>${fmtDate(it.updatedAt)}</div>
      <div><strong>Status</strong>${esc(it.state)}${it.closedAt ? " · " + fmtDate(it.closedAt) : ""}</div>
      <div><strong>Repository</strong>${esc(it.repo)}</div>
    </div>
  `;

  $("#drawerBackdrop").hidden = false;
  $("#detailDrawer").hidden = false;
  $("#closeDrawerBtn").onclick = closeDrawer;

  const pinEl = $("#pinToggleBtn");
  if (pinEl) {
    pinEl.onclick = async () => {
      pinEl.disabled = true;
      try {
        const res = await fetch("/api/feature", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: it.url, featured: !isPinned }),
        });
        const next = await res.json();
        if (!res.ok) throw new Error(next.error || "Failed to update Featured Wins");
        catalog = next;
        renderFeatured();
        openDrawer(it.url);
      } catch (err) {
        showStatus(err.message, true);
      } finally {
        pinEl.disabled = false;
      }
    };
  }
}

function closeDrawer() {
  state.selectedUrl = "";
  $("#drawerBackdrop").hidden = true;
  $("#detailDrawer").hidden = true;
}

// Floating tooltip management (heatmap cells & nephrology info icons)
function showTooltip(target, html) {
  const tt = $("#tooltip");
  tt.innerHTML = html;
  tt.hidden = false;
  const rect = target.getBoundingClientRect();
  const ttRect = tt.getBoundingClientRect();
  let top = rect.top - ttRect.height - 10;
  if (top < 8) top = rect.bottom + 10;
  let left = rect.left + rect.width / 2 - ttRect.width / 2;
  left = Math.max(10, Math.min(window.innerWidth - ttRect.width - 10, left));
  tt.style.top = `${top}px`;
  tt.style.left = `${left}px`;
}

function hideTooltip() {
  $("#tooltip").hidden = true;
}

function bindEvents() {
  $("#stateGroup").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-state]");
    if (!btn) return;
    state.status = btn.dataset.state;
    $("#stateGroup").querySelectorAll(".seg").forEach((b) => b.classList.toggle("on", b === btn));
    renderTable();
  });

  $("#searchInput").oninput = (e) => {
    state.query = e.target.value;
    renderTable();
  };
  $("#typeFilter").onchange = (e) => {
    state.type = e.target.value;
    renderTable();
  };
  $("#repoFilter").onchange = (e) => {
    state.repo = e.target.value;
    renderTable();
  };
  $("#clearDateBtn").onclick = () => {
    state.selectedDate = "";
    renderHeatmap();
    renderTable();
  };

  // Heatmap hover & click
  const grid = $("#heatmapGrid");
  const handleCellEnter = (e) => {
    const cell = e.target.closest(".cell[data-date]");
    if (!cell) return;
    const total = Number(cell.dataset.total);
    const prs = Number(cell.dataset.prs);
    const issues = Number(cell.dataset.issues);
    const merged = Number(cell.dataset.merged);
    const line =
      total === 0
        ? "No NeoLab contributions"
        : `${prs} PR${prs === 1 ? "" : "s"} · ${issues} issue${issues === 1 ? "" : "s"}${merged ? ` · ${merged} merged` : ""}`;
    showTooltip(cell, `<strong>${esc(fmtDayIso(cell.dataset.date))}</strong><div class="tt-sub">${esc(line)}</div>`);
  };
  grid.addEventListener("mouseover", handleCellEnter);
  grid.addEventListener("focusin", handleCellEnter);
  grid.addEventListener("mouseout", (e) => {
    if (e.target.closest(".cell[data-date]")) hideTooltip();
  });
  grid.addEventListener("focusout", (e) => {
    if (e.target.closest(".cell[data-date]")) hideTooltip();
  });
  grid.addEventListener("click", (e) => {
    const cell = e.target.closest(".cell[data-date]");
    if (!cell) return;
    const d = cell.dataset.date;
    state.selectedDate = state.selectedDate === d ? "" : d;
    if (state.selectedDate) {
      state.status = "ALL";
      $("#stateGroup").querySelectorAll(".seg").forEach((b) => b.classList.toggle("on", b.dataset.state === "ALL"));
    }
    renderHeatmap();
    renderTable();
  });

  // Nephrology info icon hover/focus (table & featured wins)
  const showNephro = (e) => {
    const btn = e.target.closest(".info-btn[data-nephro-url]");
    if (!btn) return;
    const it = catalog.items.find((x) => x.url === btn.dataset.nephroUrl);
    if (!it) return;
    showTooltip(btn, `<strong>How ${esc(it.repo)} helps nephrology</strong><div>${esc(it.nephrologyImpact)}</div>`);
  };
  document.addEventListener("mouseover", showNephro);
  document.addEventListener("focusin", showNephro);
  document.addEventListener("mouseout", (e) => {
    if (e.target.closest(".info-btn[data-nephro-url]")) hideTooltip();
  });
  document.addEventListener("focusout", (e) => {
    if (e.target.closest(".info-btn[data-nephro-url]")) hideTooltip();
  });

  // Open detail drawer on clicking Featured Win card or Table row
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-stop-row]") || e.target.closest(".info-btn")) return;
    const trigger = e.target.closest("[data-open-url]");
    if (trigger) {
      hideTooltip();
      openDrawer(trigger.dataset.openUrl);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#detailDrawer").hidden) closeDrawer();
    if ((e.key === "Enter" || e.key === " ") && document.activeElement?.matches?.(".win-card[data-open-url]")) {
      e.preventDefault();
      openDrawer(document.activeElement.dataset.openUrl);
    }
  });

  $("#drawerBackdrop").onclick = closeDrawer;

  // Refresh from GitHub (local mode only)
  $("#refreshBtn").onclick = async () => {
    const btn = $("#refreshBtn");
    btn.disabled = true;
    btn.textContent = "↻ Refreshing…";
    showStatus("");
    try {
      const res = await fetch("/api/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const next = await res.json();
      if (!res.ok) throw new Error(next.error || "GitHub refresh failed");
      catalog = next;
      renderAll();
      if (state.selectedUrl) openDrawer(state.selectedUrl);
    } catch (err) {
      showStatus(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "↻ Refresh GitHub";
    }
  };
}

function renderAll() {
  $("#syncStamp").textContent = catalog.generatedAt ? `Synced ${fmtDate(catalog.generatedAt)}` : "";
  $("#refreshBtn").hidden = !catalog.localMode;
  renderKPIs();
  renderHeatmap();
  renderFeatured();
  updateRepoFilterOptions();
  renderTable();
}

async function boot() {
  initTheme();
  bindEvents();
  try {
    catalog = await fetchCatalog();
    renderAll();
  } catch (err) {
    showStatus(err.message, true);
  }
}

boot();
