const grid = document.getElementById("grid");
const searchInput = document.getElementById("search");
const sortSelect = document.getElementById("sort");
const versionSelect = document.getElementById("version");
const filterBox = document.getElementById("loaderFilters");
const emptyMsg = document.getElementById("empty");
const totalCount = document.getElementById("totalCount");
const shownCount = document.getElementById("shownCount");

const packBar = document.getElementById("packBar");
const packCount = document.getElementById("packCount");
const packStatus = document.getElementById("packStatus");
const packDownloadBtn = document.getElementById("packDownload");
const packClearBtn = document.getElementById("packClear");

const allDownloadBtn = document.getElementById("downloadAll");
const allStatus = document.getElementById("allStatus");

let activeLoader = "all";
let activeVersion = "all";
let query = "";
let sortBy = "downloads";
let selected = loadSelection();
let packBusy = false;
let allBusy = false;

const LOADER_NAMES = {
  fabric: "Fabric",
  neoforge: "NeoForge",
  forge: "Forge",
  quilt: "Quilt",
};

const VERSION_TAGS_ON_CARD = 4;
const SELECTION_KEY = "mcperf-pack-selection";

function isReleaseVersion(v) {
  return /^\d+\.\d+(\.\d+)?$/.test(v);
}

function compareVersionsDesc(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const MODS_WITH_VERSIONS = MODS.map((mod) => ({
  ...mod,
  releaseVersions: (mod.versions || []).filter(isReleaseVersion).sort(compareVersionsDesc),
}));

// Build the version dropdown from all release versions the mods support.
(function fillVersionSelect() {
  const counts = new Map();
  MODS_WITH_VERSIONS.forEach((mod) => {
    mod.releaseVersions.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  });
  const versions = [...counts.keys()].sort(compareVersionsDesc);
  versions.forEach((v) => {
    const opt = document.createElement("option");
    opt.value = v;
    opt.textContent = `${v} (${counts.get(v)} mods)`;
    versionSelect.appendChild(opt);
  });
})();

function loadSelection() {
  try {
    const raw = localStorage.getItem(SELECTION_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (e) {
    return new Set();
  }
}

function saveSelection() {
  try {
    localStorage.setItem(SELECTION_KEY, JSON.stringify([...selected]));
  } catch (e) {
    // Storage can be off. The pack still works for this visit.
  }
}

function formatNumber(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function modrinthPageUrl(slug) {
  return `https://modrinth.com/mod/${slug}`;
}

function getMods() {
  let list = MODS_WITH_VERSIONS.slice();

  if (activeLoader !== "all") {
    list = list.filter((m) => m.loaders.includes(activeLoader));
  }

  if (activeVersion !== "all") {
    list = list.filter((m) => m.releaseVersions.includes(activeVersion));
  }

  const q = query.trim().toLowerCase();
  if (q) {
    list = list.filter((m) =>
      m.name.toLowerCase().includes(q) ||
      m.author.toLowerCase().includes(q) ||
      m.desc.toLowerCase().includes(q)
    );
  }

  if (sortBy === "name") {
    list.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    list.sort((a, b) => b.downloads - a.downloads);
  }
  return list;
}

function makeVersionsRow(mod) {
  const row = document.createElement("div");
  row.className = "versions";

  const label = document.createElement("span");
  label.className = "label";
  label.textContent = "Versions:";
  row.appendChild(label);

  const versions = mod.releaseVersions;
  if (versions.length === 0) {
    const none = document.createElement("span");
    none.textContent = "No release versions listed";
    row.appendChild(none);
    return row;
  }

  versions.slice(0, VERSION_TAGS_ON_CARD).forEach((v) => {
    const tag = document.createElement("span");
    tag.className = "vtag";
    tag.textContent = v;
    row.appendChild(tag);
  });

  if (versions.length > VERSION_TAGS_ON_CARD) {
    const more = document.createElement("span");
    more.className = "vtag more";
    more.textContent = `+${versions.length - VERSION_TAGS_ON_CARD} more`;
    more.title = "All versions: " + versions.join(", ");
    row.appendChild(more);
  }
  return row;
}

// Pick the direct file link for the active version and loader.
// With no version filter, use the newest version the mod supports.
function pickDownload(mod) {
  const dl = mod.downloadUrls || {};
  const loader = activeLoader !== "all" ? activeLoader : null;

  function fromEntry(entry) {
    if (!entry) return null;
    if (loader && entry[loader]) return { url: entry[loader], loader };
    const first = Object.keys(entry)[0];
    return first ? { url: entry[first], loader: first } : null;
  }

  if (activeVersion !== "all") {
    const found = fromEntry(dl[activeVersion]);
    if (found) return { ...found, version: activeVersion };
  }
  for (const v of mod.releaseVersions) {
    const found = fromEntry(dl[v]);
    if (found) return { ...found, version: v };
  }
  return null;
}

// File for packs. With a version filter on, only that version is allowed.
function packFileFor(mod) {
  const dl = mod.downloadUrls || {};
  const loader = activeLoader !== "all" ? activeLoader : null;

  function fromEntry(entry) {
    if (!entry) return null;
    if (loader && entry[loader]) return { url: entry[loader], loader };
    const first = Object.keys(entry)[0];
    return first ? { url: entry[first], loader: first } : null;
  }

  if (activeVersion !== "all") {
    const found = fromEntry(dl[activeVersion]);
    return found ? { ...found, version: activeVersion } : null;
  }
  for (const v of mod.releaseVersions) {
    const found = fromEntry(dl[v]);
    if (found) return { ...found, version: v };
  }
  return null;
}

// Link for a dependency file. Quilt can also run Fabric mods.
function depUrlFor(dep, version, loader) {
  const entry = dep && dep.urls ? dep.urls[version] : null;
  if (!entry) return null;
  if (entry[loader]) return entry[loader];
  if (loader === "quilt" && entry.fabric) return entry.fabric;
  return null;
}

// Required dependencies for a mod file pick: [{id, name, slug, icon, url}]
function depsForPick(mod, version, loader) {
  const refs = (mod.depRefs && mod.depRefs[version] && mod.depRefs[version][loader]) || [];
  const out = [];
  for (const pid of refs) {
    const dep = DEPS[pid];
    if (!dep) continue;
    out.push({
      id: pid,
      name: dep.name,
      slug: dep.slug,
      icon: dep.icon,
      url: depUrlFor(dep, version, loader),
    });
  }
  return out;
}

function makeDetails(mod, dl) {
  const details = document.createElement("details");
  details.className = "mod-details";

  const loaderName = dl ? (LOADER_NAMES[dl.loader] || dl.loader) : "";
  let bodyHtml;

  if (dl) {
    const fileName = fileNameFromUrl(dl.url);
    const deps = depsForPick(mod, dl.version, dl.loader);
    let depsHtml;
    if (deps.length === 0) {
      depsHtml = `<p class="dep-note">No required dependencies.</p>`;
    } else {
      depsHtml = `<ul class="dep-list">` + deps.map((d) => {
        if (d.url) {
          return `<li><span class="dep-name">${escapeHtml(d.name)}</span><a class="detail-link" href="${escapeHtml(d.url)}" target="_blank" rel="noopener noreferrer" title="Download ${escapeHtml(d.name)}">Download</a></li>`;
        }
        return `<li><span class="dep-name">${escapeHtml(d.name)}</span><span class="dep-note">No file for ${escapeHtml(dl.version)} (${escapeHtml(loaderName)}). <a class="detail-link" href="${escapeHtml(modrinthPageUrl(d.slug))}" target="_blank" rel="noopener noreferrer">Mod page</a></span></li>`;
      }).join("") + `</ul>`;
    }
    bodyHtml = `
      <span class="detail-label">Mod download</span>
      <p class="detail-row">
        <span class="dep-note">${escapeHtml(fileName)}</span>
        <a class="detail-link" href="${escapeHtml(dl.url)}" target="_blank" rel="noopener noreferrer">Download mod</a>
      </p>
      <span class="detail-label">Required dependencies</span>
      ${depsHtml}
    `;
  } else {
    bodyHtml = `<p class="dep-note">No file found for this mod. Open the <a class="detail-link" href="${escapeHtml(mod.url)}" target="_blank" rel="noopener noreferrer">Modrinth page</a>.</p>`;
  }

  details.innerHTML = `
    <summary><span>Mod download and dependencies</span></summary>
    <div class="details-body">${bodyHtml}</div>
  `;
  return details;
}

function makeCard(mod) {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.slug = mod.slug;
  if (selected.has(mod.slug)) card.classList.add("selected");

  const tags = mod.loaders
    .map((l) => `<span class="tag ${l}">${LOADER_NAMES[l] || l}</span>`)
    .join("");

  const icon = mod.icon
    ? `<img class="icon" src="${escapeHtml(mod.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
    : `<div class="icon" aria-hidden="true"></div>`;

  const dl = pickDownload(mod);
  const href = dl ? dl.url : mod.url;
  const label = dl ? "Download mod" : "Open on Modrinth";
  const hint = dl
    ? `Download for Minecraft ${dl.version} (${LOADER_NAMES[dl.loader] || dl.loader})`
    : "Open the mod page on Modrinth";
  const checked = selected.has(mod.slug) ? "checked" : "";

  card.innerHTML = `
    <div class="card-top">
      ${icon}
      <div>
        <h2>${escapeHtml(mod.name)}</h2>
        <p class="author">by ${escapeHtml(mod.author)}</p>
      </div>
    </div>
    <p class="desc">${escapeHtml(mod.desc)}</p>
    <div class="meta">
      ${tags}
      <span class="downloads" title="${mod.downloads.toLocaleString()} downloads">${formatNumber(mod.downloads)} downloads</span>
    </div>
    <div class="actions">
      <a class="link" href="${escapeHtml(href)}" title="${escapeHtml(hint)}" target="_blank" rel="noopener noreferrer">${label}</a>
      <label class="pick" title="Tick to add this mod to the pack zip">
        <input type="checkbox" class="pick-box" data-slug="${escapeHtml(mod.slug)}" ${checked}>
        <span>Add to pack</span>
      </label>
    </div>
  `;
  const actions = card.querySelector(".actions");
  card.insertBefore(makeVersionsRow(mod), actions);
  card.insertBefore(makeDetails(mod, dl), actions);
  return card;
}

function render() {
  const list = getMods();
  grid.replaceChildren(...list.map(makeCard));
  shownCount.textContent = list.length;
  emptyMsg.hidden = list.length > 0;
}

function updatePackBar() {
  const count = selected.size;
  packCount.textContent = count === 1 ? "1 mod in pack" : `${count} mods in pack`;
  packBar.hidden = count === 0 && !packBusy;
  packDownloadBtn.disabled = packBusy || count === 0;
  allDownloadBtn.disabled = allBusy || packBusy || MODS_WITH_VERSIONS.length === 0;
  if (allBusy) allDownloadBtn.disabled = true;
}

/* ---------- Zip builder (no compression, jars are already compressed) ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const DOS_DATE = 33; // 1980-01-01

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const size = file.data.length;
    const crc = crc32(file.data);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    parts.push(local, file.data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);

    offset += local.length + size;
  }

  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

function fileNameFromUrl(url) {
  const last = url.split("/").pop() || "mod.jar";
  let name;
  try {
    name = decodeURIComponent(last);
  } catch (e) {
    name = last;
  }
  return name.replace(/[<>:"\\|?*\u0000-\u001f]/g, "_");
}

function describePick() {
  return [
    activeVersion === "all" ? "their newest version" : `Minecraft ${activeVersion}`,
    activeLoader === "all" ? null : LOADER_NAMES[activeLoader],
  ].filter(Boolean).join(", ");
}

/* ---------- Pack file list + zip download ---------- */

// Build the download list from mods. Adds required dependencies, no repeats.
function collectFiles(modsList) {
  const items = [];
  const seenUrls = new Set();
  const skippedMods = [];
  const missingDeps = new Set();

  function add(url, label) {
    if (!url || seenUrls.has(url)) return;
    seenUrls.add(url);
    items.push({ url, label });
  }

  for (const mod of modsList) {
    const file = packFileFor(mod);
    if (!file) {
      skippedMods.push(mod.name);
      continue;
    }
    add(file.url, mod.name);
    for (const dep of depsForPick(mod, file.version, file.loader)) {
      if (dep.url) add(dep.url, `${mod.name} needs ${dep.name}`);
      else missingDeps.add(dep.name);
    }
  }
  return { items, skippedMods, missingDeps: [...missingDeps] };
}

async function fetchAndZip(items, { zipName, statusEl, describe }) {
  const files = [];
  const usedNames = new Set();
  const failed = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    statusEl.textContent = `Downloading ${i + 1} of ${items.length}: ${item.label}...`;
    try {
      const res = await fetch(item.url, { mode: "cors" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = new Uint8Array(await res.arrayBuffer());

      let name = fileNameFromUrl(item.url);
      if (usedNames.has(name)) name = `${i + 1}-${name}`;
      while (usedNames.has(name)) name = `${i + 1}-${name}`;
      usedNames.add(name);

      files.push({ name, data });
    } catch (e) {
      failed.push(item.label);
    }
  }

  if (files.length === 0) {
    statusEl.textContent = "Nothing was downloaded. Check your internet connection and try again.";
    return;
  }

  statusEl.textContent = "Making the zip file...";
  const blob = buildZip(files);

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = zipName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);

  const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);
  let msg = `Pack ready: ${files.length} files, ${sizeMb} MB, for ${describe}.`;
  if (failed.length > 0) msg += ` ${failed.length} files failed to download.`;
  statusEl.textContent = msg;
}

async function downloadSelectedPack() {
  if (packBusy || selected.size === 0) return;
  packBusy = true;
  packStatus.textContent = "";
  updatePackBar();

  const picked = MODS_WITH_VERSIONS.filter((m) => selected.has(m.slug));
  const { items, skippedMods, missingDeps } = collectFiles(picked);
  const describe = describePick();

  if (items.length === 0) {
    packStatus.textContent = `No selected mod has a file for ${describe}. Change the version or loader filter.`;
    packBusy = false;
    updatePackBar();
    return;
  }

  const ver = activeVersion === "all" ? "latest" : activeVersion;
  const loader = activeLoader === "all" ? "" : `-${activeLoader}`;
  await fetchAndZip(items, {
    zipName: `mc-performance-pack-${ver}${loader}.zip`,
    statusEl: packStatus,
    describe,
  });

  if (skippedMods.length > 0) {
    packStatus.textContent += ` Skipped ${skippedMods.length} that do not match: ${skippedMods.join(", ")}.`;
  }
  if (missingDeps.length > 0) {
    packStatus.textContent += ` No dependency file found for: ${missingDeps.join(", ")}.`;
  }

  packBusy = false;
  updatePackBar();
}

async function downloadEverything() {
  if (allBusy || packBusy) return;
  allBusy = true;
  allStatus.textContent = "";
  updatePackBar();

  const listed = getMods();
  const { items, skippedMods, missingDeps } = collectFiles(listed);
  const describe = describePick();

  if (items.length === 0) {
    allStatus.textContent = "No mods match the current filters.";
    allBusy = false;
    updatePackBar();
    return;
  }

  const ver = activeVersion === "all" ? "latest" : activeVersion;
  const loader = activeLoader === "all" ? "" : `-${activeLoader}`;
  await fetchAndZip(items, {
    zipName: `mc-performance-all-${ver}${loader}.zip`,
    statusEl: allStatus,
    describe,
  });

  if (skippedMods.length > 0) {
    allStatus.textContent += ` Skipped ${skippedMods.length} mods with no file for ${describe}.`;
  }
  if (missingDeps.length > 0) {
    allStatus.textContent += ` No dependency file found for: ${missingDeps.join(", ")}.`;
  }

  allBusy = false;
  updatePackBar();
}

/* ---------- Events ---------- */

totalCount.textContent = MODS.length;

searchInput.addEventListener("input", () => {
  query = searchInput.value;
  render();
});

sortSelect.addEventListener("change", () => {
  sortBy = sortSelect.value;
  render();
});

versionSelect.addEventListener("change", () => {
  activeVersion = versionSelect.value;
  packStatus.textContent = "";
  allStatus.textContent = "";
  render();
});

filterBox.addEventListener("click", (e) => {
  const btn = e.target.closest(".chip");
  if (!btn) return;
  activeLoader = btn.dataset.loader;
  filterBox.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === btn));
  packStatus.textContent = "";
  allStatus.textContent = "";
  render();
});

grid.addEventListener("change", (e) => {
  const box = e.target.closest(".pick-box");
  if (!box) return;
  const slug = box.dataset.slug;
  if (box.checked) selected.add(slug);
  else selected.delete(slug);
  const card = box.closest(".card");
  if (card) card.classList.toggle("selected", box.checked);
  packStatus.textContent = "";
  saveSelection();
  updatePackBar();
});

packDownloadBtn.addEventListener("click", downloadSelectedPack);

packClearBtn.addEventListener("click", () => {
  if (packBusy) return;
  selected = new Set();
  saveSelection();
  packStatus.textContent = "";
  render();
  updatePackBar();
});

allDownloadBtn.addEventListener("click", downloadEverything);

render();
updatePackBar();
