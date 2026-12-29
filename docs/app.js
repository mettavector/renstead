const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function trackEvent(event, params = {}) {
  if (Array.isArray(window.dataLayer)) {
    window.dataLayer.push({ event, ...params });
  }
}

let catalog = null;
let scene3d = null;
const state = {
  track: "kidney",
  stageId: "pct",
  stageFilterRepos: null, // null | { label: string, repos: Set<string> }
  status: "OPEN",
  type: "ALL",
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

// ==================== HERO 3D CFD FLOW FIELD + PARALLAX ====================
function initFlowFieldHero() {
  const canvas = $("#flowCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const canvasLayer = $("#canvasLayer");
  const hudLayer = $("#hudLayer");
  const heroContent = $("#heroContent");
  const scrollCue = $("#scrollCue");

  const C1 = [52, 211, 153];   // viridian (#34d399)
  const C2 = [234, 179, 8];    // warm gold (#eab308)
  const C3 = [167, 243, 208];  // pale mint (#a7f3d0)
  const C1L = [5, 150, 105];
  const C2L = [180, 83, 9];
  const C3L = [16, 185, 129];

  let width = 1000, height = 600;
  let scrollProgress = 0;
  let pointerX = 0, pointerY = 0;
  let smoothPX = 0, smoothPY = 0;
  let t = 0;

  const streamlines = [];
  for (let s = 0; s < 26; s++) {
    const row = (s / 25 - 0.5) * 2.6;
    const zOff = Math.sin(s * 1.7) * 0.85;
    const pts = [];
    for (let i = 0; i < 48; i++) {
      const u = i / 47;
      const x = (u - 0.5) * 4.4;
      const dist2 = x * x * 0.55 + row * row * 1.4;
      const deflect = Math.exp(-dist2 * 0.9) * (row >= 0 ? 0.65 : -0.65);
      const y = row + deflect + Math.sin(x * 1.5 + s * 0.4) * 0.10;
      const z = zOff * (1 - 0.25 * Math.exp(-dist2)) + Math.cos(x * 1.1 + s) * 0.16;
      pts.push({ x, y, z, u });
    }
    streamlines.push({ pts, seed: s });
  }

  const rgba = (arr, a) => `rgba(${arr[0]}, ${arr[1]}, ${arr[2]}, ${a.toFixed(3)})`;

  function resize() {
    const rect = canvasLayer.getBoundingClientRect();
    width = Math.max(300, rect.width);
    height = Math.max(300, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function project(x, y, z, rotY, rotX, shiftX, shiftY, scale) {
    const cy = Math.cos(rotY), sy = Math.sin(rotY);
    const x1 = x * cy - z * sy;
    const z1 = x * sy + z * cy;
    const cx = Math.cos(rotX), sx = Math.sin(rotX);
    const y2 = y * cx - z1 * sx;
    const z2 = y * sx + z1 * cx;
    const fov = 5.2;
    const p = fov / (fov + z2 + 2.8);
    return { sx: width * shiftX + x1 * scale * p, sy: height * shiftY + y2 * scale * p, z: z2, p };
  }

  function draw() {
    t += 0.009;
    smoothPX += (pointerX - smoothPX) * 0.06;
    smoothPY += (pointerY - smoothPY) * 0.06;
    ctx.clearRect(0, 0, width, height);

    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    const glow1 = isLight ? "rgba(5, 150, 105, 0.14)" : "rgba(52, 211, 153, 0.20)";
    const glow2 = isLight ? "rgba(180, 83, 9, 0.06)" : "rgba(234, 179, 8, 0.09)";

    const gx = width * 0.67 + smoothPX * 16;
    const gy = height * 0.44 - scrollProgress * 22 + smoothPY * 10;
    const grad = ctx.createRadialGradient(gx, gy, 10, gx, gy, Math.max(width, height) * 0.55);
    grad.addColorStop(0, glow1);
    grad.addColorStop(0.45, glow2);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const rotY = (t * 0.45 + scrollProgress * 1.25 + smoothPX * 0.35) * 0.45 - 0.25;
    const rotX = (0.30 + Math.sin(t * 0.35) * 0.10 + scrollProgress * 0.40 - smoothPY * 0.22) * 0.7;
    const baseScale = Math.min(width, height) * 0.38 * (1 + scrollProgress * 0.12) * 0.82;

    streamlines.forEach((line, idx) => {
      const proj = line.pts.map((pt) => {
        const wave = Math.sin(t * 2.0 - pt.u * 7.0 + idx * 0.3) * 0.06;
        return project(pt.x, pt.y + wave, pt.z, rotY, rotX, 0.62, 0.44, baseScale);
      });
      const pal = isLight ? [C1L, C2L, C3L] : [C1, C2, C3];
      const col = pal[idx % 3];

      ctx.lineWidth = 1.15;
      ctx.strokeStyle = rgba(col, isLight ? 0.25 : 0.28);
      ctx.beginPath();
      for (let i = 0; i < proj.length; i++) {
        if (i === 0) ctx.moveTo(proj[i].sx, proj[i].sy);
        else ctx.lineTo(proj[i].sx, proj[i].sy);
      }
      ctx.stroke();

      const head = (t * 0.22 + idx * 0.13 + scrollProgress * 0.4) % 1;
      const hi = Math.floor(head * (proj.length - 6));
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = rgba(col, 0.88);
      ctx.beginPath();
      for (let j = 0; j < 6; j++) {
        const pt = proj[hi + j];
        if (j === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.stroke();
    });

    requestAnimationFrame(draw);
  }

  function onScroll() {
    const sy = window.scrollY || 0;
    scrollProgress = Math.max(0, Math.min(1, sy / 420));
    canvasLayer.style.transform = `translate3d(0, ${(sy * 0.36).toFixed(1)}px, 0) scale(${(1 + scrollProgress * 0.06).toFixed(3)})`;
    hudLayer.style.transform = `translate3d(0, ${(sy * 0.22).toFixed(1)}px, 0)`;
    hudLayer.style.opacity = Math.max(0, 1 - scrollProgress * 1.4).toFixed(3);
    heroContent.style.transform = `translate3d(0, ${(-sy * 0.11).toFixed(1)}px, 0)`;
    heroContent.style.opacity = Math.max(0.15, 1 - scrollProgress * 1.05).toFixed(3);
    scrollCue.style.opacity = Math.max(0, 1 - scrollProgress * 3.5).toFixed(3);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("mousemove", (e) => {
    pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  });
  window.addEventListener("resize", resize);

  resize();
  onScroll();
  requestAnimationFrame(draw);
}

// ==================== THEME ====================
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("renstead-theme", theme);
  $("#themeLabel").textContent = theme === "dark" ? "Light" : "Dark";
  $("#themeIcon").textContent = theme === "dark" ? "☀" : "◐";
  scene3d?.setTheme(theme);
}

function initTheme() {
  const saved = localStorage.getItem("renstead-theme");
  applyTheme(saved === "light" ? "light" : "dark");
  $("#themeToggle").onclick = () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    applyTheme(next);
    trackEvent("theme_toggle", { theme: next });
  };
}

function showStatus(msg) {
  const el = $("#statusBanner");
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = msg;
}

async function fetchCatalog() {
  try {
    const res = await fetch("/api/catalog", { cache: "no-store" });
    if (res.ok) return await res.json();
  } catch (_) {}
  const res = await fetch("./catalog.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Unable to load Renstead catalog.");
  return await res.json();
}

// ==================== KPIs ====================
function renderKPIs() {
  const s = catalog.stats;
  const kpis = [
    { val: s.openPRs, label: "Open PRs", accent: true },
    { val: (s.mergedPRs || 0) + (s.adoptions || 0), label: "Merged & Upstream Adopted", accent: false },
    { val: s.reposImproved, label: "Active Kidney Repos", accent: true },
    { val: s.openIssues, label: "Open Issues", accent: false },
  ];
  $("#kpiGrid").innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi">
        <div class="kpi-k">${esc(k.label)}</div>
        <div class="kpi-val ${k.accent ? "accent" : ""}">${k.val}</div>
      </div>`
    )
    .join("");
}

// ==================== 3D STACK EXPLORER ====================
function currentTrackObj() {
  const list = catalog.stack?.tracks || [];
  return list.find((t) => t.id === state.track) || list[0];
}

function renderStackUI() {
  const tr = currentTrackObj();
  if (!tr) return;
  if (!tr.stages.some((s) => s.id === state.stageId)) {
    state.stageId = tr.stages[0].id;
  }

  $("#stageTabs").innerHTML = tr.stages
    .map(
      (st) => `
      <button type="button" class="stage-tab tier-${st.tier} ${st.id === state.stageId ? "on" : ""}" data-stage-tab="${esc(st.id)}">
        <span class="dot-tier dot-${st.tier === "whitespace" ? "ws" : st.tier}"></span>
        <span>${esc(st.code)} · ${esc(st.name)}</span>
      </button>`
    )
    .join("");

  const st = tr.stages.find((s) => s.id === state.stageId) || tr.stages[0];
  const activeRepos = st.activeRepos || [];
  const matchingCount = catalog.items.filter((it) => activeRepos.includes(it.repo)).length;

  const repoCardsHtml = activeRepos
    .map((repo) => {
      const repoItems = catalog.items.filter((it) => it.repo === repo).length;
      const meta = catalog.repos?.[repo] || {};
      const ghUrl = `https://github.com/${repo}`;
      const filterChip = repoItems
        ? `<button type="button" class="repo-chip" data-filter-repo="${esc(repo)}">${repoItems} tracked · Filter ↓</button>`
        : "";
      const note = meta.purpose ? `<div class="active-repo-note">${esc(meta.purpose)}</div>` : "";
      return `
        <div class="active-repo-card">
          <div class="active-repo-row">
            <a class="active-repo-link" href="${esc(ghUrl)}" target="_blank" rel="noopener noreferrer">${esc(repo)} ↗</a>
            ${filterChip}
          </div>
          ${note}
        </div>`;
    })
    .join("");

  const stageFilterBtnHtml = matchingCount
    ? `<div style="margin-top:8px">
         <button type="button" class="btn" id="filterStageLedgerBtn">Filter Ledger to this stage (${matchingCount}) ↓</button>
       </div>`
    : "";

  const activeHtml = activeRepos.length
    ? `<div>
        <div class="stage-block-label">Active Renstead Repos (${activeRepos.length}${matchingCount ? ` · ${matchingCount} tracked contributions` : ""})</div>
        <div class="active-repo-list">${repoCardsHtml}</div>
        ${stageFilterBtnHtml}
      </div>`
    : "";

  const wsHtml = (st.whitespaces || []).length
    ? st.whitespaces
        .map(
          (w) => `
          <div class="ws-callout">
            <strong>Open Research Whitespace</strong>
            ${esc(w)}
          </div>`
        )
        .join("")
    : "";

  $("#stageDetail").innerHTML = `
    <div class="stage-detail-top">
      <h3>${esc(st.code)} · ${esc(st.name)}</h3>
      <span class="scale-tag">${esc(st.scale)}</span>
    </div>
    <p class="muted" style="margin:0;line-height:1.5">${esc(st.summary)}</p>
    ${activeHtml}
    ${wsHtml}
  `;

  const filterBtn = $("#filterStageLedgerBtn");
  if (filterBtn) {
    filterBtn.onclick = () => {
      state.stageFilterRepos = { label: `${st.code} · ${st.name}`, repos: new Set(activeRepos) };
      state.repo = "";
      $("#repoFilter").value = "";
      state.status = "ALL";
      $("#stateGroup").querySelectorAll(".seg").forEach((b) => b.classList.toggle("on", b.dataset.state === "ALL"));
      renderTable();
      $("#ledger").scrollIntoView({ behavior: "smooth", block: "start" });
    };
  }

  // Whitespaces strip
  const wsList = catalog.stack?.whitespaces || [];
  $("#whitespacesGrid").innerHTML = wsList
    .map(
      (w) => `
      <button type="button" class="ws-card" data-ws-track="${esc(w.track)}" data-ws-stage="${esc(w.stageId)}">
        <div class="ws-card-title">${esc(w.title)}</div>
        <div class="ws-card-body">${esc(w.summary)}</div>
      </button>`
    )
    .join("");
}

function init3DAtlas() {
  const canvas = $("#scene3dCanvas");
  const overlay = $("#scene3dOverlay");
  if (!canvas || typeof window.createRenstead3D !== "function") {
    $("#scene3dFallback").hidden = false;
    return;
  }
  scene3d = window.createRenstead3D({
    canvas,
    overlay,
    onSelectStage: (stageId) => {
      state.stageId = stageId;
      trackEvent("atlas_stage_select", { track: state.track, stage_id: stageId });
      renderStackUI();
    },
  });
  if (!scene3d) {
    $("#scene3dFallback").hidden = false;
  } else {
    scene3d.selectStage(state.stageId);
  }
}

// ==================== 365-DAY CONTRIBUTION GRAPH ====================
function renderHeatmap() {
  const hm = catalog.heatmap365;
  $("#heatmapSummary").textContent =
    `${hm.totalContributions} NeoLab PRs & issues across ${hm.activeDays} active days (${fmtDayIso(hm.startDate)} – ${fmtDayIso(hm.endDate)})`;

  const [sy, sm, sd] = hm.startDate.split("-").map(Number);
  const startDow = new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (const d of hm.days) cells.push(d);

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

// ==================== FEATURED WINS ====================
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

// ==================== CONTRIBUTIONS LEDGER ====================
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
    if (state.stageFilterRepos && !state.stageFilterRepos.repos.has(it.repo)) return false;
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

  const clearStageBtn = $("#clearStageBtn");
  if (state.stageFilterRepos) {
    clearStageBtn.hidden = false;
    clearStageBtn.textContent = `Stage: ${state.stageFilterRepos.label} ×`;
  } else {
    clearStageBtn.hidden = true;
  }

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

// ==================== DETAIL DRAWER ====================
function openDrawer(url) {
  const it = catalog.items.find((x) => x.url === url);
  if (!it) return;
  state.selectedUrl = url;
  const isPinned = (catalog.featuredUrls || []).includes(it.url) && it.featured;
  const pinBtn = catalog.localMode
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
      <a class="btn-cta" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Open on GitHub ↗</a>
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
        showStatus(err.message);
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

// ==================== TOOLTIP ====================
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

// ==================== EVENTS ====================
function bindEvents() {
  // 3D track switch
  $("#trackGroup").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-track]");
    if (!btn) return;
    state.track = btn.dataset.track;
    $("#trackGroup").querySelectorAll(".seg").forEach((b) => b.classList.toggle("on", b === btn));
    const tr = currentTrackObj();
    state.stageId = tr?.stages?.[0]?.id || "";
    scene3d?.setTrack(state.track);
    scene3d?.selectStage(state.stageId);
    trackEvent("atlas_track_switch", { track: state.track });
    renderStackUI();
  });

  // Stage tab click
  $("#stageTabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-stage-tab]");
    if (!btn) return;
    state.stageId = btn.dataset.stageTab;
    scene3d?.selectStage(state.stageId);
    trackEvent("atlas_stage_select", { track: state.track, stage_id: state.stageId });
    renderStackUI();
  });

  // Click active repo chip inside stage inspector -> filter ledger to that repo
  $("#stageDetail").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-filter-repo]");
    if (!chip) return;
    state.stageFilterRepos = null;
    state.repo = chip.dataset.filterRepo;
    $("#repoFilter").value = state.repo;
    state.status = "ALL";
    $("#stateGroup").querySelectorAll(".seg").forEach((b) => b.classList.toggle("on", b.dataset.state === "ALL"));
    renderTable();
    $("#ledger").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // Click whitespace card -> jump 3D camera to that track & stage
  $("#whitespacesGrid").addEventListener("click", (e) => {
    const card = e.target.closest("[data-ws-stage]");
    if (!card) return;
    const nextTrack = card.dataset.wsTrack;
    const nextStage = card.dataset.wsStage;
    if (nextTrack !== state.track) {
      state.track = nextTrack;
      $("#trackGroup").querySelectorAll(".seg").forEach((b) => b.classList.toggle("on", b.dataset.track === state.track));
      scene3d?.setTrack(state.track);
    }
    state.stageId = nextStage;
    scene3d?.selectStage(nextStage);
    renderStackUI();
    $("#atlas3d").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  $("#zoomInBtn").onclick = () => scene3d?.zoomBy(-1.4);
  $("#zoomOutBtn").onclick = () => scene3d?.zoomBy(1.4);
  $("#reset3dBtn").onclick = () => scene3d?.resetView();

  // Ledger controls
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
    state.stageFilterRepos = null;
    renderTable();
  };
  $("#clearDateBtn").onclick = () => {
    state.selectedDate = "";
    renderHeatmap();
    renderTable();
  };
  $("#clearStageBtn").onclick = () => {
    state.stageFilterRepos = null;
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

  // Nephrology info icon hover/focus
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

  // Detail drawer trigger
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-stop-row]") || e.target.closest(".info-btn")) return;
    const trigger = e.target.closest("[data-open-url]");
    if (trigger) {
      hideTooltip();
      const it = catalog.items.find((x) => x.url === trigger.dataset.openUrl);
      if (it) trackEvent("contribution_open", { repo: it.repo, number: it.number, type: it.type, state: it.state });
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
      showStatus(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "↻ Refresh";
    }
  };
}

function renderAll() {
  $("#syncStamp").textContent = catalog.generatedAt ? `SYNCED ${fmtDate(catalog.generatedAt).toUpperCase()}` : "";
  $("#refreshBtn").hidden = !catalog.localMode;
  renderKPIs();
  renderStackUI();
  renderHeatmap();
  renderFeatured();
  updateRepoFilterOptions();
  renderTable();
}

async function boot() {
  initTheme();
  initFlowFieldHero();
  bindEvents();
  try {
    catalog = await fetchCatalog();
    renderAll();
    init3DAtlas();
  } catch (err) {
    showStatus(err.message);
  }
}

boot();
