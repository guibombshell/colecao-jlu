let W = 3600;
let H = 2484;
const STORAGE_KEY = "colecao-jlu-v3";
const LEGACY_KEYS = ["colecao-jlu-v2", "colecao-jlu-v1"];
const PROD_URL = "https://colecao-jlu.vercel.app/";
const HUD_SPACE = 132;
const SIDEBAR_SPACE = 308;

const DEFAULT_LISTS = [
  { id: "comprados-2027", name: "Comprados 2027", color: "#ffd54f" },
  { id: "infancia", name: "Da minha infância", color: "#64b5f6" },
  { id: "coleguinha", name: "Do coleguinha", color: "#69f0ae" },
  { id: "spotted", name: "Spotted", color: "#ff7b9c" },
];

const COLOR_PALETTE = [
  "#ffd54f",
  "#64b5f6",
  "#69f0ae",
  "#ff7b9c",
  "#ce93d8",
  "#ffb74d",
  "#4dd0e1",
  "#ef5350",
];

const stage = document.getElementById("stage");
const board = document.getElementById("board");
const canvas = document.getElementById("poster");
const overlay = document.getElementById("overlay");
const hoverGroup = document.getElementById("hover-group");
const hoverFrame = document.getElementById("hover-frame");
const hoverStroke = document.getElementById("hover-stroke");
const pulseGroup = document.getElementById("pulse-group");
const pulseStroke = document.getElementById("pulse-stroke");
const pulseShadow = document.getElementById("pulse-shadow");
const ctx = canvas.getContext("2d", { willReadFrequently: true });

const sidebar = document.getElementById("sidebar");
const sidebarClose = document.getElementById("sidebar-close");
const sidebarOpenBtn = document.getElementById("sidebar-open");
const sidebarTotal = document.getElementById("sidebar-total");
const fabCount = document.getElementById("fab-count");
const sidebarSearch = document.getElementById("sidebar-search");
const sidebarContent = document.getElementById("sidebar-content");
const syncBanner = document.getElementById("sync-banner");
const sendToVercelBtn = document.getElementById("send-to-vercel");
const copySyncLinkBtn = document.getElementById("copy-sync-link");
const exportJsonBtn = document.getElementById("export-json");
const importJsonBtn = document.getElementById("import-json");
const importFileInput = document.getElementById("import-file");
const toastEl = document.getElementById("toast");

const filterPills = document.getElementById("filter-pills");
const addListBtn = document.getElementById("add-list-btn");
const contextLabel = document.getElementById("context-label");
const ownedCount = document.getElementById("owned-count");
const totalLabel = document.getElementById("total-label");
const percentLabel = document.getElementById("percent-label");
const barFill = document.getElementById("bar-fill");
const modeTip = document.getElementById("mode-tip");
const hoverTags = document.getElementById("hover-tags");

const tagPopover = document.getElementById("tag-popover");
const popoverThumb = document.getElementById("popover-thumb");
const popoverTitle = document.getElementById("popover-title");
const popoverNameForm = document.getElementById("popover-name-form");
const popoverNameInput = document.getElementById("popover-name-input");
const popoverList = document.getElementById("popover-list");
const popoverClose = document.getElementById("popover-close");
const popoverAdd = document.getElementById("popover-add");

const listModal = document.getElementById("list-modal");
const listForm = document.getElementById("list-form");
const modalTitle = document.getElementById("modal-title");
const modalClose = document.getElementById("modal-close");
const modalCancel = document.getElementById("modal-cancel");
const listNameInput = document.getElementById("list-name-input");
const colorSwatches = document.getElementById("color-swatches");
const listDeleteBtn = document.getElementById("list-delete-btn");

const state = loadState();
let posterImg;
let labels;
let alpha;
let pixels;
let boxes;
let contours = {};
let colorData;
let ghostData;
let base;
let frame;
let total = 0;
let hover = 0;
let previewId = 0;
let popoverFigureId = 0;
let editingListId = null;
let inlineEditKey = null;
let selectedModalColor = COLOR_PALETTE[0];
let pendingFigureAfterCreate = 0;
const thumbCache = new Map();

let zoom = 1;
let panX = 0;
let panY = 0;
let fitScale = 1;

const pointers = new Map();
let drag = null;
let pinch = null;

function loadState() {
  const defaultSidebarOpen = window.innerWidth >= 960;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.lists) && parsed.items && typeof parsed.items === "object") {
        const lists = parsed.lists.filter((l) => l && typeof l.id === "string" && typeof l.name === "string");
        const validIds = new Set(lists.map((l) => l.id));
        const items = {};
        for (const [k, arr] of Object.entries(parsed.items)) {
          const fid = Number(k);
          if (!Number.isInteger(fid) || !Array.isArray(arr)) continue;
          const clean = [...new Set(arr.filter((lid) => validIds.has(lid)))];
          if (clean.length) items[fid] = clean;
        }
        const names = {};
        if (parsed.names && typeof parsed.names === "object") {
          for (const [k, v] of Object.entries(parsed.names)) {
            const fid = Number(k);
            if (Number.isInteger(fid) && typeof v === "string" && v.trim()) {
              names[fid] = v.trim();
            }
          }
        }
        const activeFilter =
          parsed.activeFilter === "all" || validIds.has(parsed.activeFilter)
            ? parsed.activeFilter
            : "all";
        const sidebarOpen =
          typeof parsed.sidebarOpen === "boolean" ? parsed.sidebarOpen : defaultSidebarOpen;
        return { lists, items, names, activeFilter, sidebarOpen };
      }
    }
  } catch {
    // fallback to defaults
  }

  const lists = DEFAULT_LISTS.map((l) => ({ ...l }));
  const items = {};
  for (const key of LEGACY_KEYS) {
    try {
      const legacy = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(legacy) && legacy.length) {
        for (const id of legacy) {
          if (Number.isInteger(id)) items[id] = [lists[0].id];
        }
        break;
      }
    } catch {
      // ignore legacy errors
    }
  }
  return { lists, items, names: {}, activeFilter: "all", sidebarOpen: defaultSidebarOpen };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function getListById(id) {
  return state.lists.find((l) => l.id === id) || null;
}

function getFigureLists(fid) {
  return state.items[fid] || [];
}

function getFigureName(fid) {
  return state.names[fid] || "";
}

function displayFigureName(fid) {
  return state.names[fid] || `Boneco #${fid}`;
}

function setFigureName(fid, rawName) {
  const clean = rawName.trim();
  if (clean) {
    state.names[fid] = clean;
  } else {
    delete state.names[fid];
  }
  saveState();
  renderSidebar();
  updateHoverTags();
  if (popoverFigureId === fid) {
    popoverTitle.textContent = displayFigureName(fid);
  }
}

function hasFigureInList(fid, listId) {
  const arr = state.items[fid];
  return Boolean(arr && arr.includes(listId));
}

function isFigureActiveInFilter(fid) {
  const arr = state.items[fid];
  if (!arr || !arr.length) return false;
  if (state.activeFilter === "all") return true;
  return arr.includes(state.activeFilter);
}

function figuresInList(listId) {
  const out = [];
  for (const [k, arr] of Object.entries(state.items)) {
    if (arr.includes(listId)) out.push(Number(k));
  }
  return out.sort((a, b) => a - b);
}

function countInList(listId) {
  let c = 0;
  for (const arr of Object.values(state.items)) {
    if (arr.includes(listId)) c += 1;
  }
  return c;
}

function countTotalMarked() {
  return Object.keys(state.items).length;
}

function countInActiveFilter() {
  if (state.activeFilter === "all") return countTotalMarked();
  return countInList(state.activeFilter);
}

function getThumb(fid) {
  if (thumbCache.has(fid)) return thumbCache.get(fid);
  if (!posterImg || !boxes || !boxes[fid]) return "";
  const [x0, y0, x1, y1] = boxes[fid];
  const pad = 8;
  const sx = Math.max(0, x0 - pad);
  const sy = Math.max(0, y0 - pad);
  const sw = Math.min(W - sx, x1 - x0 + 1 + pad * 2);
  const sh = Math.min(H - sy, y1 - y0 + 1 + pad * 2);
  const tw = 60;
  const th = 76;
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const tctx = c.getContext("2d");
  const scale = Math.min(tw / sw, th / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  tctx.drawImage(posterImg, sx, sy, sw, sh, (tw - dw) / 2, (th - dh) / 2, dw, dh);
  const url = c.toDataURL("image/jpeg", 0.85);
  thumbCache.set(fid, url);
  return url;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Não foi possível abrir ${src}`));
    image.src = src;
  });
}

function imageDataOf(image) {
  const buffer = document.createElement("canvas");
  buffer.width = image.naturalWidth;
  buffer.height = image.naturalHeight;
  const bufferCtx = buffer.getContext("2d", { willReadFrequently: true });
  bufferCtx.drawImage(image, 0, 0);
  return bufferCtx.getImageData(0, 0, buffer.width, buffer.height);
}

function stampColor(target, id, strength = 1) {
  const list = pixels[id];
  if (!list) return;
  const src = colorData.data;
  const bg = ghostData.data;
  const dst = target.data;
  for (let n = 0; n < list.length; n += 1) {
    const idx = list[n];
    const cov = (alpha[idx] / 255) * strength;
    const offset = idx * 4;
    if (cov >= 0.995) {
      dst[offset] = src[offset];
      dst[offset + 1] = src[offset + 1];
      dst[offset + 2] = src[offset + 2];
    } else if (cov > 0.005) {
      const inv = 1 - cov;
      dst[offset] = src[offset] * cov + bg[offset] * inv;
      dst[offset + 1] = src[offset + 1] * cov + bg[offset + 1] * inv;
      dst[offset + 2] = src[offset + 2] * cov + bg[offset + 2] * inv;
    } else {
      dst[offset] = bg[offset];
      dst[offset + 1] = bg[offset + 1];
      dst[offset + 2] = bg[offset + 2];
    }
    dst[offset + 3] = 255;
  }
}

function copyPixels(srcImg, dstImg, id) {
  const list = pixels[id];
  if (!list) return;
  const src = srcImg.data;
  const dst = dstImg.data;
  for (let n = 0; n < list.length; n += 1) {
    const offset = list[n] * 4;
    dst[offset] = src[offset];
    dst[offset + 1] = src[offset + 1];
    dst[offset + 2] = src[offset + 2];
    dst[offset + 3] = 255;
  }
}

function putRect(imgData, id) {
  const box = boxes[id];
  if (!box) return;
  ctx.putImageData(imgData, 0, 0, box[0], box[1], box[2] - box[0] + 1, box[3] - box[1] + 1);
}

function rebuildFull() {
  previewId = 0;
  base.data.set(ghostData.data);
  for (const key of Object.keys(state.items)) {
    const id = Number(key);
    if (pixels[id] && isFigureActiveInFilter(id)) {
      stampColor(base, id, 1);
    }
  }
  frame.data.set(base.data);
  ctx.putImageData(frame, 0, 0);
}

function repaintSingleFigure(id) {
  if (!id || !pixels[id]) return;
  if (previewId === id) previewId = 0;
  if (isFigureActiveInFilter(id)) {
    stampColor(base, id, 1);
  } else {
    copyPixels(ghostData, base, id);
  }
  copyPixels(base, frame, id);
  putRect(frame, id);
}

function outlineColorFor(id) {
  if (!id) return "#ffffff";
  if (state.activeFilter !== "all") {
    if (hasFigureInList(id, state.activeFilter)) {
      const list = getListById(state.activeFilter);
      return list ? list.color : "#ffd54f";
    }
    return "#ffffff";
  }
  const fLists = getFigureLists(id);
  if (fLists.length) {
    const first = getListById(fLists[0]);
    if (first) return first.color;
  }
  return "#ffffff";
}

function updateContour() {
  const activeId = popoverFigureId || hover;
  const path = activeId && contours[activeId];
  if (path) {
    document.documentElement.style.setProperty("--ring-color", outlineColorFor(activeId));
    hoverFrame.setAttribute("d", path);
    hoverStroke.setAttribute("d", path);
    hoverGroup.classList.add("is-visible");
  } else {
    hoverGroup.classList.remove("is-visible");
  }
}

function updateHoverTags() {
  if (!hover || !pixels[hover] || popoverFigureId) {
    hoverTags.classList.remove("is-visible");
    return;
  }
  const fLists = getFigureLists(hover)
    .map(getListById)
    .filter(Boolean);
  const customName = getFigureName(hover);

  hoverTags.innerHTML = "";
  if (customName) {
    const nameEl = document.createElement("span");
    nameEl.className = "hover-name";
    nameEl.textContent = customName;
    hoverTags.appendChild(nameEl);
  }
  if (fLists.length) {
    for (const list of fLists) {
      const chip = document.createElement("span");
      chip.className = "tag-chip";
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.style.background = list.color;
      chip.append(dot, document.createTextNode(list.name));
      hoverTags.appendChild(chip);
    }
  } else if (!customName) {
    const active = state.activeFilter === "all" ? null : getListById(state.activeFilter);
    hoverTags.textContent = active
      ? `Sem marcação · Clique para adicionar em "${active.name}"`
      : "Sem marcação · Clique para nomear e escolher listas";
  }
  hoverTags.classList.add("is-visible");
}

function triggerPulse(id, color = "#ffd54f") {
  const path = contours[id];
  if (!path) return;
  document.documentElement.style.setProperty("--pulse-color", color);
  pulseShadow.setAttribute("flood-color", color);
  pulseStroke.setAttribute("d", path);
  pulseGroup.classList.remove("is-animating");
  void pulseGroup.getBoundingClientRect();
  pulseGroup.classList.add("is-animating");
}

function syncHoverPreview() {
  const nextPreview =
    hover && pixels[hover] && !isFigureActiveInFilter(hover) ? hover : 0;

  if (previewId && previewId !== nextPreview) {
    copyPixels(base, frame, previewId);
    putRect(frame, previewId);
    previewId = 0;
  }
  if (nextPreview && previewId !== nextPreview) {
    stampColor(frame, nextPreview, 0.72);
    putRect(frame, nextPreview);
    previewId = nextPreview;
  }
  updateContour();
  updateHoverTags();
  stage.classList.toggle("is-figure", Boolean(hover && pixels[hover]) && !drag);
}

/* Sidebar Panel */
function sidebarOccupiesStage() {
  return state.sidebarOpen && window.innerWidth >= 900;
}

function availableWidth() {
  return window.innerWidth - (sidebarOccupiesStage() ? SIDEBAR_SPACE : 0);
}

function applySidebarVisibility(refit = false) {
  sidebar.classList.toggle("is-collapsed", !state.sidebarOpen);
  sidebarOpenBtn.hidden = state.sidebarOpen;
  document.body.classList.toggle("has-sidebar", sidebarOccupiesStage());
  if (refit) fit();
}

function setSidebarOpen(open) {
  state.sidebarOpen = open;
  saveState();
  applySidebarVisibility(true);
}

function focusFigure(fid, listColor = "#ffd54f") {
  if (!boxes || !boxes[fid]) return;
  const [x0, y0, x1, y1] = boxes[fid];
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const targetZoom = clampZoom(Math.max(zoom, fitScale * 2.4));
  const stageW = availableWidth();
  const stageH = window.innerHeight - HUD_SPACE;
  zoom = targetZoom;
  panX = stageW / 2 - cx * zoom;
  panY = stageH / 2 - cy * zoom;
  applyView();
  triggerPulse(fid, listColor);
}

function renderSidebar() {
  const totalMarked = countTotalMarked();
  sidebarTotal.textContent = String(totalMarked);
  fabCount.textContent = String(totalMarked);

  const query = sidebarSearch.value.trim().toLowerCase();
  sidebarContent.innerHTML = "";

  const listsToShow =
    state.activeFilter === "all"
      ? state.lists
      : state.lists.filter((l) => l.id === state.activeFilter);

  let renderedAnyGroup = false;

  for (const list of listsToShow) {
    const fids = figuresInList(list.id);
    const listMatchesQuery = query && list.name.toLowerCase().includes(query);
    const filteredFids = query
      ? fids.filter((fid) => listMatchesQuery || displayFigureName(fid).toLowerCase().includes(query))
      : fids;

    if (query && !listMatchesQuery && !filteredFids.length) continue;
    renderedAnyGroup = true;

    const group = document.createElement("section");
    group.className = "sidebar-group";

    const head = document.createElement("button");
    head.type = "button";
    head.className = `sidebar-group-head${state.activeFilter === list.id ? " is-active-list" : ""}`;
    head.style.setProperty("--group-color", list.color);
    head.title =
      state.activeFilter === list.id ? "Mostrar todas as listas" : `Filtrar por "${list.name}"`;

    const left = document.createElement("span");
    left.className = "sidebar-group-left";
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = list.color;
    const gname = document.createElement("span");
    gname.className = "sidebar-group-name";
    gname.textContent = list.name;
    left.append(dot, gname);

    const badge = document.createElement("span");
    badge.className = "pill-count";
    badge.textContent = String(fids.length);

    head.append(left, badge);
    head.addEventListener("click", () => {
      setActiveFilter(state.activeFilter === list.id ? "all" : list.id);
    });
    group.appendChild(head);

    if (!filteredFids.length) {
      const empty = document.createElement("p");
      empty.className = "sidebar-empty-group";
      empty.textContent = "Nenhum boneco marcado ainda";
      group.appendChild(empty);
    } else {
      for (const fid of filteredFids) {
        const key = `${list.id}:${fid}`;
        const row = document.createElement("div");
        row.className = "char-row";

        const img = document.createElement("img");
        img.className = "char-thumb";
        img.src = getThumb(fid);
        img.alt = displayFigureName(fid);

        const meta = document.createElement("div");
        meta.className = "char-meta";

        if (inlineEditKey === key) {
          const input = document.createElement("input");
          input.type = "text";
          input.maxLength = 40;
          input.className = "char-inline-input";
          input.value = getFigureName(fid);
          input.placeholder = "Nome do personagem…";
          const commit = () => {
            if (inlineEditKey !== key) return;
            inlineEditKey = null;
            setFigureName(fid, input.value);
          };
          input.addEventListener("click", (e) => e.stopPropagation());
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              inlineEditKey = null;
              renderSidebar();
            }
          });
          input.addEventListener("blur", commit);
          meta.appendChild(input);
          requestAnimationFrame(() => {
            input.focus();
            input.select();
          });
        } else {
          const nameSpan = document.createElement("span");
          const hasName = Boolean(getFigureName(fid));
          nameSpan.className = `char-name${hasName ? "" : " is-unnamed"}`;
          nameSpan.textContent = displayFigureName(fid);
          meta.appendChild(nameSpan);
        }

        const actions = document.createElement("div");
        actions.className = "char-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "char-btn";
        editBtn.textContent = "✎";
        editBtn.title = "Nomear personagem";
        editBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          inlineEditKey = key;
          renderSidebar();
        });

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "char-btn is-remove";
        removeBtn.textContent = "×";
        removeBtn.title = `Remover de "${list.name}"`;
        removeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleFigureInList(fid, list.id);
        });

        actions.append(editBtn, removeBtn);
        row.append(img, meta, actions);

        row.addEventListener("mouseenter", () => setHover(fid));
        row.addEventListener("mouseleave", () => {
          if (hover === fid) setHover(0);
        });
        row.addEventListener("click", () => {
          if (inlineEditKey === key) return;
          focusFigure(fid, list.color);
        });

        group.appendChild(row);
      }
    }

    sidebarContent.appendChild(group);
  }

  if (!renderedAnyGroup) {
    const emptyAll = document.createElement("p");
    emptyAll.className = "sidebar-empty-all";
    emptyAll.textContent = query
      ? `Nenhum resultado para "${sidebarSearch.value.trim()}".`
      : "Clique em um boneco no pôster para marcá-lo e cadastrar o nome.";
    sidebarContent.appendChild(emptyAll);
  }
}

function renderFilterPills() {
  filterPills.innerHTML = "";

  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.role = "tab";
  allBtn.className = `pill${state.activeFilter === "all" ? " is-active" : ""}`;
  allBtn.style.setProperty("--pill-color", "#7ec8ff");
  allBtn.setAttribute("aria-selected", String(state.activeFilter === "all"));
  const allCount = document.createElement("span");
  allCount.className = "pill-count";
  allCount.textContent = String(countTotalMarked());
  allBtn.append(document.createTextNode("Todos"), allCount);
  allBtn.addEventListener("click", () => setActiveFilter("all"));
  filterPills.appendChild(allBtn);

  for (const list of state.lists) {
    const isActive = state.activeFilter === list.id;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.role = "tab";
    btn.className = `pill${isActive ? " is-active" : ""}`;
    btn.style.setProperty("--pill-color", list.color);
    btn.setAttribute("aria-selected", String(isActive));

    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = list.color;

    const count = document.createElement("span");
    count.className = "pill-count";
    count.textContent = String(countInList(list.id));

    const edit = document.createElement("span");
    edit.className = "pill-edit";
    edit.textContent = "✎";
    edit.title = `Editar "${list.name}"`;
    edit.addEventListener("click", (e) => {
      e.stopPropagation();
      openListModal(list.id);
    });

    btn.append(dot, document.createTextNode(list.name), count, edit);
    btn.addEventListener("click", () => setActiveFilter(list.id));
    filterPills.appendChild(btn);
  }
}

function updateHud() {
  const activeList = state.activeFilter === "all" ? null : getListById(state.activeFilter);
  const shown = countInActiveFilter();
  const percent = total ? (shown / total) * 100 : 0;

  contextLabel.textContent = activeList ? activeList.name : "Coleção";
  document.documentElement.style.setProperty(
    "--bar-color",
    activeList ? activeList.color : "#ffd54f"
  );
  ownedCount.textContent = String(shown);
  totalLabel.textContent = ` de ${total}`;
  barFill.style.width = `${percent}%`;
  percentLabel.textContent = `${Math.round(percent)}%`;
  ownedCount.title = shown === total && total ? "Coleção completa!" : "";

  modeTip.textContent = activeList
    ? `Clique marca em "${activeList.name}" · Botão direito edita nome e listas`
    : "Clique em um boneco para nomear e escolher listas";

  renderFilterPills();
  renderSidebar();
}

function setActiveFilter(filterId) {
  if (state.activeFilter === filterId) return;
  closePopover();
  state.activeFilter = filterId;
  saveState();
  rebuildFull();
  updateHud();
  syncHoverPreview();
}

function toggleFigureInList(fid, listId) {
  if (!fid || !pixels[fid]) return false;
  const list = getListById(listId);
  if (!list) return false;

  const current = state.items[fid] ? [...state.items[fid]] : [];
  const idx = current.indexOf(listId);
  let added = false;
  if (idx >= 0) {
    current.splice(idx, 1);
  } else {
    current.push(listId);
    added = true;
  }

  if (current.length) {
    state.items[fid] = current;
  } else {
    delete state.items[fid];
  }

  saveState();
  repaintSingleFigure(fid);
  if (added && isFigureActiveInFilter(fid)) {
    triggerPulse(fid, list.color);
  }
  updateHud();
  syncHoverPreview();
  if (popoverFigureId === fid) {
    renderPopoverItems(fid);
  }
  return added;
}

/* Per-figure Name + Tag Picker Popover */
function renderPopoverItems(fid) {
  popoverList.innerHTML = "";
  if (!state.lists.length) {
    const empty = document.createElement("p");
    empty.style.cssText = "margin:6px 4px;font-size:0.8rem;color:rgba(235,244,255,0.65)";
    empty.textContent = "Nenhuma lista criada ainda.";
    popoverList.appendChild(empty);
    return;
  }
  for (const list of state.lists) {
    const checked = hasFigureInList(fid, list.id);
    const item = document.createElement("button");
    item.type = "button";
    item.className = `popover-item${checked ? " is-checked" : ""}`;
    item.style.setProperty("--item-color", list.color);

    const left = document.createElement("span");
    left.className = "popover-item-left";
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = list.color;
    const name = document.createElement("span");
    name.className = "popover-item-name";
    name.textContent = list.name;
    left.append(dot, name);

    const check = document.createElement("span");
    check.className = "popover-check";
    check.textContent = checked ? "✓" : "";

    item.append(left, check);
    item.addEventListener("click", () => toggleFigureInList(fid, list.id));
    popoverList.appendChild(item);
  }
}

function openPopover(fid, clientX, clientY, focusName = false) {
  if (!fid || !pixels[fid]) return;
  popoverFigureId = fid;
  popoverThumb.src = getThumb(fid);
  popoverTitle.textContent = displayFigureName(fid);
  popoverNameInput.value = getFigureName(fid);
  renderPopoverItems(fid);
  tagPopover.hidden = false;

  const pad = 12;
  const rightLimit = availableWidth();
  const popW = tagPopover.offsetWidth || 256;
  const popH = tagPopover.offsetHeight || 290;
  let left = clientX + 16;
  let top = clientY - 32;
  if (left + popW + pad > rightLimit) {
    left = clientX - popW - 16;
  }
  left = Math.max(pad, Math.min(left, rightLimit - popW - pad));
  top = Math.max(pad, Math.min(top, window.innerHeight - HUD_SPACE - popH - pad));
  tagPopover.style.left = `${Math.round(left)}px`;
  tagPopover.style.top = `${Math.round(top)}px`;

  updateContour();
  updateHoverTags();
  if (focusName) {
    requestAnimationFrame(() => {
      popoverNameInput.focus();
      popoverNameInput.select();
    });
  }
}

function closePopover() {
  if (!popoverFigureId) return;
  popoverFigureId = 0;
  tagPopover.hidden = true;
  updateContour();
  updateHoverTags();
}

popoverNameInput.addEventListener("input", () => {
  if (popoverFigureId) setFigureName(popoverFigureId, popoverNameInput.value);
});

popoverNameForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (popoverFigureId) {
    setFigureName(popoverFigureId, popoverNameInput.value);
    closePopover();
  }
});

/* Create / Edit List Modal */
function renderSwatches() {
  colorSwatches.innerHTML = "";
  for (const hex of COLOR_PALETTE) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `swatch${selectedModalColor === hex ? " is-selected" : ""}`;
    btn.style.background = hex;
    btn.setAttribute("aria-label", `Cor ${hex}`);
    btn.addEventListener("click", () => {
      selectedModalColor = hex;
      renderSwatches();
    });
    colorSwatches.appendChild(btn);
  }
}

function openListModal(listId = null, assignToFigure = 0) {
  editingListId = listId;
  pendingFigureAfterCreate = assignToFigure;
  const existing = listId ? getListById(listId) : null;
  modalTitle.textContent = existing ? "Editar lista" : "Nova lista";
  listNameInput.value = existing ? existing.name : "";
  selectedModalColor = existing
    ? existing.color
    : COLOR_PALETTE[state.lists.length % COLOR_PALETTE.length];
  listDeleteBtn.hidden = !existing;
  renderSwatches();
  listModal.hidden = false;
  requestAnimationFrame(() => listNameInput.focus());
}

function closeListModal() {
  listModal.hidden = true;
  editingListId = null;
  pendingFigureAfterCreate = 0;
}

function makeListId(name) {
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  let id = slug || "lista";
  let n = 2;
  while (getListById(id)) {
    id = `${slug || "lista"}-${n}`;
    n += 1;
  }
  return id;
}

listForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = listNameInput.value.trim();
  if (!name) return;

  if (editingListId) {
    const list = getListById(editingListId);
    if (list) {
      list.name = name;
      list.color = selectedModalColor;
    }
    saveState();
    updateHud();
    updateContour();
    if (popoverFigureId) renderPopoverItems(popoverFigureId);
    closeListModal();
    return;
  }

  const newList = { id: makeListId(name), name, color: selectedModalColor };
  state.lists.push(newList);
  const targetFig = pendingFigureAfterCreate;
  closeListModal();

  if (targetFig) {
    toggleFigureInList(targetFig, newList.id);
    if (popoverFigureId === targetFig) renderPopoverItems(targetFig);
  } else {
    state.activeFilter = newList.id;
    saveState();
    rebuildFull();
    updateHud();
    syncHoverPreview();
  }
});

listDeleteBtn.addEventListener("click", () => {
  if (!editingListId) return;
  const list = getListById(editingListId);
  if (!list) return;
  if (!confirm(`Excluir a lista "${list.name}" e remover suas marcações?`)) return;

  state.lists = state.lists.filter((l) => l.id !== editingListId);
  for (const [k, arr] of Object.entries(state.items)) {
    const next = arr.filter((id) => id !== editingListId);
    if (next.length) state.items[k] = next;
    else delete state.items[k];
  }
  if (state.activeFilter === editingListId) {
    state.activeFilter = "all";
  }
  saveState();
  closeListModal();
  closePopover();
  rebuildFull();
  updateHud();
  syncHoverPreview();
});

sidebarClose.addEventListener("click", () => setSidebarOpen(false));
sidebarOpenBtn.addEventListener("click", () => setSidebarOpen(true));
sidebarSearch.addEventListener("input", renderSidebar);

addListBtn.addEventListener("click", () => openListModal(null, 0));
popoverAdd.addEventListener("click", () => openListModal(null, popoverFigureId));
popoverClose.addEventListener("click", closePopover);
modalClose.addEventListener("click", closeListModal);
modalCancel.addEventListener("click", closeListModal);
listModal.addEventListener("click", (e) => {
  if (e.target === listModal) closeListModal();
});

/* Pan, Zoom & Hit Testing */
function clampZoom(value) {
  return Math.min(Math.max(value, fitScale * 0.85), fitScale * 8.0);
}

function applyView() {
  board.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
}

function fit() {
  const stageW = availableWidth();
  const stageH = window.innerHeight - HUD_SPACE;
  fitScale = Math.min((stageW - 16) / W, (stageH - 16) / H);
  zoom = fitScale;
  panX = (stageW - W * zoom) / 2;
  panY = Math.max(8, (stageH - H * zoom) / 2);
  applyView();
}

function zoomAt(clientX, clientY, nextZoom) {
  closePopover();
  const next = clampZoom(nextZoom);
  const rect = stage.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const imageX = (x - panX) / zoom;
  const imageY = (y - panY) / zoom;
  zoom = next;
  panX = x - imageX * zoom;
  panY = y - imageY * zoom;
  applyView();
}

function figureAt(clientX, clientY) {
  const rect = stage.getBoundingClientRect();
  const x = Math.round((clientX - rect.left - panX) / zoom);
  const y = Math.round((clientY - rect.top - panY) / zoom);
  if (x < 0 || y < 0 || x >= W || y >= H) return 0;
  const direct = labels[y * W + x];
  if (direct) return direct;

  let best = 0;
  let bestDistance = 121;
  for (let dy = -10; dy <= 10; dy += 1) {
    for (let dx = -10; dx <= 10; dx += 1) {
      const distance = dx * dx + dy * dy;
      if (!distance || distance >= bestDistance) continue;
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const id = labels[yy * W + xx];
      if (id) {
        best = id;
        bestDistance = distance;
      }
    }
  }
  return best;
}

function setHover(id) {
  if (id === hover) return;
  hover = id;
  syncHoverPreview();
}

function handleFigureClick(id, clientX, clientY) {
  if (!id || !pixels[id]) {
    closePopover();
    return;
  }
  if (state.activeFilter === "all") {
    if (popoverFigureId === id) {
      closePopover();
    } else {
      openPopover(id, clientX, clientY, !getFigureName(id));
    }
  } else {
    const added = toggleFigureInList(id, state.activeFilter);
    if (added && !getFigureName(id)) {
      openPopover(id, clientX, clientY, true);
    } else {
      closePopover();
    }
  }
}

function indexFigures() {
  pixels = Array.from({ length: total + 1 }, () => []);
  boxes = Array.from({ length: total + 1 }, () => [W, H, 0, 0]);
  for (let i = 0; i < labels.length; i += 1) {
    const id = labels[i];
    if (id && id <= total) {
      pixels[id].push(i);
      const x = i % W;
      const y = (i - x) / W;
      const b = boxes[id];
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
  }
}

stage.addEventListener("pointerdown", (event) => {
  if (event.button === 2) return;
  stage.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size >= 2) {
    closePopover();
    const [a, b] = [...pointers.values()];
    pinch = {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      zoom,
      ix: ((a.x + b.x) / 2 - panX) / zoom,
      iy: ((a.y + b.y) / 2 - panY) / zoom,
    };
    drag = null;
    stage.classList.add("is-dragging");
    setHover(0);
    return;
  }
  drag = {
    x: event.clientX,
    y: event.clientY,
    panX,
    panY,
    moved: false,
    id: figureAt(event.clientX, event.clientY),
  };
});

stage.addEventListener("pointermove", (event) => {
  if (pointers.has(event.pointerId)) {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    zoom = clampZoom(pinch.zoom * (dist / pinch.dist));
    panX = cx - pinch.ix * zoom;
    panY = cy - pinch.iy * zoom;
    applyView();
    return;
  }
  if (!drag) {
    setHover(figureAt(event.clientX, event.clientY));
    return;
  }
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (dx * dx + dy * dy > 16) {
    drag.moved = true;
    closePopover();
    stage.classList.add("is-dragging");
    setHover(0);
  }
  if (drag.moved) {
    panX = drag.panX + dx;
    panY = drag.panY + dy;
    applyView();
  }
});

function endPointer(event) {
  pointers.delete(event.pointerId);
  if (pointers.size < 2) pinch = null;
  if (drag && event.pointerId !== undefined) {
    if (!drag.moved) handleFigureClick(drag.id, event.clientX, event.clientY);
    drag = null;
    stage.classList.remove("is-dragging");
    setHover(figureAt(event.clientX, event.clientY));
  }
}

stage.addEventListener("pointerup", endPointer);
stage.addEventListener("pointercancel", endPointer);
stage.addEventListener("pointerleave", () => {
  if (!drag && !pinch) setHover(0);
});

stage.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  const id = figureAt(event.clientX, event.clientY);
  if (id && pixels[id]) {
    openPopover(id, event.clientX, event.clientY, true);
  } else {
    closePopover();
  }
});

stage.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0011);
    zoomAt(event.clientX, event.clientY, zoom * factor);
  },
  { passive: false }
);

document.getElementById("zoom-in").addEventListener("click", () => {
  zoomAt(availableWidth() / 2, (window.innerHeight - HUD_SPACE) / 2, zoom * 1.28);
});
document.getElementById("zoom-out").addEventListener("click", () => {
  zoomAt(availableWidth() / 2, (window.innerHeight - HUD_SPACE) / 2, zoom / 1.28);
});
document.getElementById("fit").addEventListener("click", () => {
  closePopover();
  fit();
});

document.getElementById("clear").addEventListener("click", () => {
  const active = state.activeFilter === "all" ? null : getListById(state.activeFilter);
  const shown = countInActiveFilter();
  if (!shown) return;
  const msg = active
    ? `Limpar todas as marcações da lista "${active.name}"?`
    : "Apagar todas as marcações de todas as listas?";
  if (!confirm(msg)) return;

  if (active) {
    for (const [k, arr] of Object.entries(state.items)) {
      const next = arr.filter((id) => id !== active.id);
      if (next.length) state.items[k] = next;
      else delete state.items[k];
    }
  } else {
    state.items = {};
  }
  saveState();
  closePopover();
  rebuildFull();
  updateHud();
  syncHoverPreview();
});

window.addEventListener("resize", () => {
  closePopover();
  applySidebarVisibility(true);
});

window.addEventListener("keydown", (event) => {
  if (!listModal.hidden) {
    if (event.key === "Escape") closeListModal();
    return;
  }
  if (event.key === "Escape") {
    closePopover();
    return;
  }
  if (event.target && event.target.matches("input, textarea")) return;

  if (event.key === "+" || event.key === "=") {
    zoomAt(availableWidth() / 2, (window.innerHeight - HUD_SPACE) / 2, zoom * 1.28);
  } else if (event.key === "-" || event.key === "_") {
    zoomAt(availableWidth() / 2, (window.innerHeight - HUD_SPACE) / 2, zoom / 1.28);
  } else if (event.key === "0") {
    closePopover();
    fit();
  }
});

let toastTimer = null;
function showToast(msg, ms = 4200) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, ms);
}

function encodePayload(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodePayload(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

function buildExportObject() {
  return {
    version: 3,
    lists: state.lists,
    items: state.items,
    names: state.names,
  };
}

function buildSyncUrl() {
  return `${PROD_URL}#import=${encodePayload(buildExportObject())}`;
}

function mergeImportedData(data) {
  if (!data || typeof data !== "object") return 0;

  const incomingLists = Array.isArray(data.lists) ? data.lists : [];
  const validListIds = new Set(state.lists.map((l) => l.id));
  for (const l of incomingLists) {
    if (!l || typeof l.id !== "string" || typeof l.name !== "string") continue;
    const existing = getListById(l.id);
    if (existing) {
      existing.name = l.name;
      if (typeof l.color === "string") existing.color = l.color;
    } else {
      state.lists.push({
        id: l.id,
        name: l.name,
        color: typeof l.color === "string" ? l.color : COLOR_PALETTE[0],
      });
      validListIds.add(l.id);
    }
  }

  let importedCount = 0;
  if (data.items && typeof data.items === "object") {
    for (const [k, arr] of Object.entries(data.items)) {
      const fid = Number(k);
      if (!Number.isInteger(fid) || !Array.isArray(arr)) continue;
      if (pixels && (!pixels[fid] || !pixels[fid].length)) continue;
      const clean = arr.filter((lid) => validListIds.has(lid));
      if (!clean.length) continue;
      const prev = state.items[fid] || [];
      const merged = [...new Set([...prev, ...clean])];
      state.items[fid] = merged;
      importedCount += 1;
    }
  }

  if (data.names && typeof data.names === "object") {
    for (const [k, v] of Object.entries(data.names)) {
      const fid = Number(k);
      if (Number.isInteger(fid) && typeof v === "string" && v.trim()) {
        state.names[fid] = v.trim();
      }
    }
  }

  saveState();
  return importedCount;
}

function consumeUrlImport() {
  const hash = location.hash || "";
  if (!hash.startsWith("#import=")) return 0;
  const raw = hash.slice("#import=".length);
  try {
    const parsed = decodePayload(raw);
    const n = mergeImportedData(parsed);
    history.replaceState(null, "", location.pathname + location.search);
    return n;
  } catch {
    history.replaceState(null, "", location.pathname + location.search);
    return -1;
  }
}

sendToVercelBtn.addEventListener("click", () => {
  const url = buildSyncUrl();
  window.open(url, "_blank", "noopener") || (location.href = url);
});

copySyncLinkBtn.addEventListener("click", async () => {
  const url = buildSyncUrl();
  try {
    await navigator.clipboard.writeText(url);
    showToast("✓ Link com sua coleção copiado! Abra no navegador ou celular.");
  } catch {
    prompt("Copie o link com sua coleção:", url);
  }
});

exportJsonBtn.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(buildExportObject(), null, 2)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "colecao-jlu-backup.json";
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("✓ Backup colecao-jlu-backup.json baixado!");
});

importJsonBtn.addEventListener("click", () => importFileInput.click());
importFileInput.addEventListener("change", async () => {
  const file = importFileInput.files && importFileInput.files[0];
  importFileInput.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const n = mergeImportedData(parsed);
    rebuildFull();
    updateHud();
    syncHoverPreview();
    showToast(`✓ ${n} personagem(ns) importado(s) com sucesso!`);
  } catch {
    showToast("Arquivo de backup inválido.");
  }
});

async function start() {
  const v = "?v=13";
  const isLocal = location.hostname === "127.0.0.1" || location.hostname === "localhost";
  syncBanner.hidden = !isLocal;

  const [poster, ghost, maskImg, contourJson] = await Promise.all([
    loadImage(`public/poster.jpg${v}`),
    loadImage(`public/ghost.jpg${v}`),
    loadImage(`public/mask.png${v}`),
    fetch(`public/contours.json${v}`).then((r) => {
      if (!r.ok) throw new Error("Contornos vetoriais não encontrados");
      return r.json();
    }),
  ]);

  posterImg = poster;
  W = poster.naturalWidth;
  H = poster.naturalHeight;
  board.style.width = `${W}px`;
  board.style.height = `${H}px`;
  canvas.width = W;
  canvas.height = H;
  overlay.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const maskRgba = imageDataOf(maskImg).data;
  const count = W * H;
  labels = new Uint16Array(count);
  alpha = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    const o = i * 4;
    const id = maskRgba[o] | (maskRgba[o + 1] << 8);
    labels[i] = id;
    alpha[i] = maskRgba[o + 2];
    if (id > total) total = id;
  }

  contours = contourJson.paths || {};
  colorData = imageDataOf(poster);
  ghostData = imageDataOf(ghost);
  base = new ImageData(new Uint8ClampedArray(ghostData.data), W, H);
  frame = new ImageData(W, H);
  indexFigures();

  const importedFromHash = consumeUrlImport();

  for (const key of Object.keys(state.items)) {
    const id = Number(key);
    if (!pixels[id] || !pixels[id].length) delete state.items[key];
  }

  rebuildFull();
  applySidebarVisibility(true);
  updateHud();
  syncHoverPreview();
  document.body.classList.add("is-ready");

  if (importedFromHash > 0) {
    showToast(`✓ ${importedFromHash} personagem(ns) atualizado(s) nesta versão!`);
  } else if (importedFromHash === -1) {
    showToast("Não foi possível importar os dados do link.");
  }
}

start().catch((error) => {
  document.getElementById("loading-text").textContent = error.message;
});
