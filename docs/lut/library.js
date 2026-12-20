// library.js - browser for the CC BY-SA 4.0 film look library (docs/lut/library).
// The library ships compact 17^3 uint8 tables (display sRGB, .cube order) plus WebP previews rendered
// from our own synthetic reference scenes. A selected table is turned back into a plain .cube file in
// the browser and handed to the normal LUT import flow, so ranking, fitting, packing and the builder's
// checksum match all work unchanged.
import { formatCube, Lut, applyLut } from "./lutcore.js";

const BASE = "library/";
const cache = new Map();
const DETAIL_W = 480, DETAIL_H = 360;
let samplePromise = null;

export async function loadLibraryIndex(url = BASE + "index.json") {
  const r = await fetch(url);
  if (!r.ok) throw new Error("look library: HTTP " + r.status);
  const idx = await r.json();
  if (idx.format !== "om10mi-look-library" || !Array.isArray(idx.looks)) throw new Error("look library: unexpected format");
  return idx;
}

// item from index.json + the loaded index -> { text, bytes, fileName, lut }: a deterministic .cube file
// (same bytes are downloadable from the page and are what the look file's sha256 refers to).
// The promise is cached so a card click and the detail view never fetch the table twice.
export function loadLibraryCube(item, index) {
  if (cache.has(item.id)) return cache.get(item.id);
  const p = (async () => {
    const r = await fetch(BASE + item.table);
    if (!r.ok) throw new Error("library table: HTTP " + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    const n = Number(item.grid) || Number(index.grid);
    if (buf.length !== n * n * n * 3) throw new Error("library table: size mismatch");
    const data = new Float64Array(buf.length);
    for (let i = 0; i < buf.length; i++) data[i] = buf[i] / 255;
    const lut = new Lut(n, data);
    const comment = "om10mi-mods look library: " + item.name + ". " + (index.credit_short || "CC BY-SA 4.0");
    const text = formatCube(lut, item.name, comment);
    const bytes = new TextEncoder().encode(text);
    return { text, bytes, fileName: item.id + ".cube", lut };
  })();
  cache.set(item.id, p);
  p.catch(() => cache.delete(item.id));
  return p;
}

// the 640x480 CC0 preview photo (owner-supplied), decoded once for the larger detail view
function loadDetailPhoto(index) {
  if (!samplePromise) {
    samplePromise = (async () => {
      const file = (index.sample && index.sample.file) || "sample-hedge.webp";
      const img = new Image();
      img.src = BASE + file;
      await img.decode();
      const cv = document.createElement("canvas");
      cv.width = DETAIL_W; cv.height = DETAIL_H;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, DETAIL_W, DETAIL_H);
      const id = ctx.getImageData(0, 0, DETAIL_W, DETAIL_H);
      const base = new Float32Array(DETAIL_W * DETAIL_H * 3);
      for (let i = 0, n = DETAIL_W * DETAIL_H; i < n; i++) {
        base[i * 3] = id.data[i * 4] / 255; base[i * 3 + 1] = id.data[i * 4 + 1] / 255; base[i * 3 + 2] = id.data[i * 4 + 2] / 255;
      }
      return { id, base };
    })();
    samplePromise.catch(() => { samplePromise = null; });
  }
  return samplePromise;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Renders the search / category / contact-sheet browser into `container`.
// opts: { onSelect(item) -> Promise|void, compact: boolean }
// returns { select(id|null), count }
export function mountLibrary(container, index, opts = {}) {
  const { onSelect, compact = false } = opts;
  const cats = index.categories || [];
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const looks = (index.looks || []).map((l) => ({
    ...l,
    catName: catName.get(l.category) || l.category,
    hay: norm([l.name, catName.get(l.category) || l.category, l.mono ? "b&w black white monochrome" : ""].join(" ")),
  }));

  const root = el("div", "lib" + (compact ? " compact" : ""));
  const tools = el("div", "lib-tools");

  // larger detail view (not in the compact panel browser): the selected look on the CC0 photo,
  // rendered live from the 17^3 table; normally the same canvas shows the card previews at 320x240.
  let detail = null, dcv = null, dnm = null, dsub = null, dBtnOrig = null, dBtnLook = null;
  let dOrig = null, dLook = null, dView = "orig", dSeq = 0;
  const paintDetail = (im) => { if (dcv && im) dcv.getContext("2d").putImageData(im, 0, 0); };
  const setDetailView = (v) => {
    if (!detail) return;
    dView = v;
    if (dBtnOrig) dBtnOrig.setAttribute("aria-pressed", String(v === "orig"));
    if (dBtnLook) dBtnLook.setAttribute("aria-pressed", String(v === "look"));
    if (v === "look" && dLook) paintDetail(dLook); else if (dOrig) paintDetail(dOrig);
  };
  if (!compact) {
    detail = el("div", "lib-detail");
    dcv = el("canvas", "lib-detail-canvas");
    dcv.width = DETAIL_W; dcv.height = DETAIL_H;
    dcv.setAttribute("role", "img");
    dcv.setAttribute("aria-label", "Larger preview of the selected look on the CC0 preview photograph");
    const side = el("div", "lib-detail-side");
    const nameLine = el("p", "lib-detail-name");
    dnm = el("strong", null, "Preview photo");
    dsub = el("span", "look-sub", "CC0 1.0 \u00b7 site owner");
    nameLine.append(dnm, dsub);
    const seg = el("div", "seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Detail view");
    dBtnOrig = el("button", null, "Original"); dBtnOrig.type = "button";
    dBtnLook = el("button", null, "Look"); dBtnLook.type = "button";
    dBtnOrig.setAttribute("aria-pressed", "true"); dBtnLook.setAttribute("aria-pressed", "false");
    dBtnOrig.disabled = true; dBtnLook.disabled = true;
    dBtnOrig.onclick = () => setDetailView("orig");
    dBtnLook.onclick = () => setDetailView("look");
    seg.append(dBtnOrig, dBtnLook);
    side.append(nameLine, seg, el("p", "hint", "Larger preview rendered live in this page: the look's 17\u00b3 table on the 640\u00d7480 CC0 photo supplied by the site owner. Card previews are the same photo at 320\u00d7240."));
    detail.append(dcv, side);
    loadDetailPhoto(index).then((sample) => {
      if (dOrig) return;
      dOrig = new ImageData(new Uint8ClampedArray(sample.id.data), DETAIL_W, DETAIL_H);
      dBtnOrig.disabled = false;
      if (!dLook) { dView = "orig"; dBtnOrig.setAttribute("aria-pressed", "true"); paintDetail(dOrig); }
    }).catch(() => { dsub.textContent = "photo unavailable"; });
  }
  const renderDetailLook = async (item) => {
    if (!detail) return;
    const seq = ++dSeq;
    const [sample, cube] = await Promise.all([loadDetailPhoto(index), loadLibraryCube(item, index)]);
    if (seq !== dSeq) return;
    if (!dOrig) dOrig = new ImageData(new Uint8ClampedArray(sample.id.data), DETAIL_W, DETAIL_H);
    const out = new Float32Array(sample.base.length);
    applyLut(cube.lut, sample.base, out, "display", 1);
    const im = new ImageData(DETAIL_W, DETAIL_H);
    for (let i = 0, n = DETAIL_W * DETAIL_H; i < n; i++) {
      im.data[i * 4] = Math.round(out[i * 3] * 255);
      im.data[i * 4 + 1] = Math.round(out[i * 3 + 1] * 255);
      im.data[i * 4 + 2] = Math.round(out[i * 3 + 2] * 255);
      im.data[i * 4 + 3] = 255;
    }
    dLook = im;
    dnm.textContent = item.name;
    dsub.textContent = item.catName + (item.mono ? " \u00b7 B&W" : "") + " \u00b7 photo: CC0 site owner";
    dBtnOrig.disabled = false; dBtnLook.disabled = false;
    dView = "look";
    dBtnOrig.setAttribute("aria-pressed", "false"); dBtnLook.setAttribute("aria-pressed", "true");
    paintDetail(dLook);
  };
  const searchWrap = el("label", "searchbar");
  const search = el("input");
  search.type = "search";
  search.placeholder = `Search ${looks.length} looks by name or film`;
  search.autocomplete = "off";
  search.spellcheck = false;
  search.setAttribute("aria-label", "Search the look library");
  searchWrap.append(search, el("span", "searchmark", "Search"));
  tools.append(searchWrap);

  const catBar = el("div", "lib-cats");
  catBar.setAttribute("role", "group");
  catBar.setAttribute("aria-label", "Look category");
  const catButtons = [];
  const addCat = (id, label, n) => {
    const b = el("button", "cat", "");
    b.type = "button";
    b.setAttribute("aria-pressed", String(id === "all"));
    b.dataset.cat = id;
    b.append(el("span", null, label), el("span", "cat-n", String(n)));
    b.onclick = () => { activeCat = id; resetAndRefresh(); };
    catBar.append(b);
    catButtons.push(b);
  };
  addCat("all", "All", looks.length);
  for (const c of cats) addCat(c.id, c.name, c.count);
  tools.append(catBar);

  const count = el("p", "lib-count");
  count.setAttribute("role", "status");
  count.setAttribute("aria-live", "polite");
  const errBox = el("p", "lib-error");
  errBox.setAttribute("role", "alert");
  errBox.hidden = true;
  const grid = el("div", "lib-grid");
  const more = el("button", "btn quiet small lib-more");
  more.type = "button";
  more.hidden = true;
  const empty = el("p", "lib-empty", "No look matches that search.");
  empty.hidden = true;
  const pageSize = compact ? 10 : 20;
  let shownLimit = pageSize;
  more.onclick = () => { shownLimit += pageSize; refresh(); };

  const cards = new Map();
  const pics = new Map();
  let selected = null;
  let busy = false;

  for (const item of looks) {
    const card = el("button", "look");
    card.type = "button";
    card.dataset.id = item.id;
    card.setAttribute("aria-pressed", "false");
    card.title = item.name + " \u00b7 " + item.catName + (item.mono ? " (black & white)" : "") + " \u00b7 preview on the CC0 sample photo";
    card.setAttribute("aria-label", item.name + ", " + item.catName + (item.mono ? ", black and white" : ""));
    const img = el("img");
    img.width = 320; img.height = 240;
    img.alt = "";
    img.dataset.src = BASE + item.preview;
    // Visible cards load eagerly (only the shown page of 20 has a src); hidden cards get their src when
    // first shown. This avoids browser lazy-load / hidden-card races. One cache-busted retry covers a
    // transient failed/304 image response.
    img.addEventListener("error", () => {
      if (img.dataset.retry) return;
      img.dataset.retry = "1";
      img.src = img.dataset.src + "?retry=1";
    });
    pics.set(item.id, img);
    const meta = el("span", "look-meta");
    meta.append(el("span", "look-name", item.name), el("span", "look-sub", item.catName + (item.mono ? " \u00b7 B&W" : "")));
    if (item.mono) {
      const badge = el("span", "look-badge", "B&W");
      badge.setAttribute("aria-hidden", "true");
      card.append(img, badge, meta);
    } else card.append(img, meta);
    card.onclick = async () => {
      if (busy) return;
      busy = true;
      errBox.hidden = true;
      const prev = selected;
      setSelected(item.id, false);
      card.setAttribute("aria-busy", "true");
      root.classList.add("busy");
      const detailTask = detail ? renderDetailLook(item).catch(() => {}) : null;
      try {
        if (onSelect) await onSelect(item);
      } catch (e) {
        errBox.textContent = "Could not load " + item.name + ": " + (e && e.message ? e.message : e) + ".";
        errBox.hidden = false;
        setSelected(prev, false);
      } finally {
        busy = false;
        card.removeAttribute("aria-busy");
        root.classList.remove("busy");
      }
      if (detailTask) await detailTask;
    };
    cards.set(item.id, card);
    grid.append(card);
  }

  function setSelected(id, scroll) {
    if (selected && cards.has(selected)) cards.get(selected).setAttribute("aria-pressed", "false");
    selected = id && cards.has(id) ? id : null;
    if (selected) {
      const c = cards.get(selected);
      c.setAttribute("aria-pressed", "true");
      if (scroll) c.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }

  let activeCat = "all";
  function refresh() {
    const q = norm(search.value.trim());
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const matches = [];
    for (const item of looks) {
      const okCat = activeCat === "all" || item.category === activeCat;
      let okQ = true;
      for (const t of tokens) if (!item.hay.includes(t)) { okQ = false; break; }
      if (okCat && okQ) matches.push(item);
    }
    const visible = new Set(matches.slice(0, shownLimit).map((x) => x.id));
    for (const item of looks) {
      const card = cards.get(item.id);
      const show = visible.has(item.id);
      if (card.hidden !== !show) card.hidden = !show;
      if (show) {
        const img = pics.get(item.id);
        if (!img.getAttribute("src")) img.src = img.dataset.src;
      }
    }
    const n = matches.length, d = visible.size;
    for (const b of catButtons) b.setAttribute("aria-pressed", String(b.dataset.cat === activeCat));
    if (n === looks.length && d === n) count.textContent = `${looks.length} looks`;
    else if (d === n) count.textContent = `${n} of ${looks.length} looks`;
    else count.textContent = `${d} shown of ${n} matching look${n === 1 ? "" : "s"}`;
    more.hidden = n <= d;
    more.textContent = `Show ${Math.min(pageSize, n - d)} more (${n - d} remaining)`;
    empty.hidden = n !== 0;
    if (n === 0) empty.textContent = q ? `No look matches \u201c${search.value.trim()}\u201d.` : "No look in this category.";
  }
  const resetAndRefresh = () => { shownLimit = pageSize; refresh(); };
  search.addEventListener("input", resetAndRefresh);

  if (detail) root.append(tools, detail, count, errBox, grid, more, empty);
  else root.append(tools, count, errBox, grid, more, empty);
  container.textContent = "";
  container.append(root);
  refresh();
  return { select: (id) => setSelected(id || null, false), get selected() { return selected; }, count: looks.length };
}
