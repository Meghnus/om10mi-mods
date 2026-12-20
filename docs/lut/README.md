# LUT to E-M10 Mark I look (om10mi-lut)

A static web page that turns a colour LUT (`.cube`, Adobe Creative Profile `.xmp`) or one of the 291 built-in film looks into a **look file**
for the custom look slots of [om10mi-mods](https://github.com/Meghnus/om10mi-mods) (Olympus OM-D **E-M10 Mark I**, model `0x1130`, firmware 1.4
only). The page ranks the camera's four base picture modes and the shipped looks against your LUT, fits a matrix and tone curves in our own
model of the camera, shows the predicted result, and writes the look file. A second step on **your PC** (`looktool/om10mi_look.py`, with your
own copy of the official firmware) writes that look into one slot of the v132 (default) or v94 release image.

Related: [om10mi-mods](https://github.com/Meghnus/om10mi-mods) (builder, look slots, guide) and
[oly-truepic-harness](https://github.com/Meghnus/oly-truepic-harness) (the firmware analysis harness). Many people asked for ports to other
OM / Olympus cameras: use these tools.

## Use

1. Serve the folder (browsers do not run ES modules from `file://`): `python -m http.server 8765` in this folder, open `http://127.0.0.1:8765/`.
   The page is plain files: no build step, no server code, no CDN, no analytics. Your LUT and photos are read into memory only. The
   Content-Security-Policy allows connections to this site only (the page fetches its own model and the look library).
2. Browse the **look library** (search, categories, photo previews) and pick a look, or open "Use your own LUT" and load a `.cube` / `.xmp`
   (or a CC0 sample). For your own LUT declare its licence and author / source (needed for CC BY / CC BY-SA tables).
3. Read the ranking, press **Fit selected row** or **Fit top 3 rows** (a few seconds), pick the base, check the preview and the dE map, choose
   name and slot, **Download look file**.
4. On your PC: `python looktool/om10mi_look.py --look NAME.look.json --slot N --base YOUR_E1139999.BIN --out DIR [--lut SOURCE.cube]`. The builder
   checks the base image (unmodified v132 default or v94 release, by sha1), the slot's base mode (a look can only go into a slot with the same
   base picture mode), re-scores the fit with the exact camera model from your own firmware tables (refuses above 0.5 dE of the file's
   prediction), writes only that slot, and runs a confinement audit. It never writes to a camera or a card by itself. For `--lut` pass the
   source `.cube` whose sha256 is in `source.sha256` (for a library look, **Download the .cube for this look**), not the resampled working 33³
   cube (**Download working 33³ .cube (resampled)**).

## Film look library (`library/`)

The workbench and pack builder ship **291 film looks** in 10 categories (Polaroid 92, Fujifilm Color 62, Kodak Color 46, Creative & Altro 33,
Fujifilm B&W 19, Kodak B&W 14, Ilford 14, Agfa 5, Rollei 4, Lomography 2); 65 are monochrome and carry a B&W badge. They are derived from
the Lightroom Look profiles of the **Gianluca Ligori HaldCLUT Collezione Completa** (<https://gianlucaligori.it/en/lightroom-presets/>), themselves derivatives of the **RawTherapee Film Simulation
Collection** (Pat David, Pavlov Dmitry, Michael Ezra), under **CC BY-SA 4.0**.

Files: `library/index.json` (search/category index, 130 kB); `library/tables/<id>.tbl` — decoded XMP RGB tables (32³, MD5 self-checked),
resampled to 17³ and quantized to uint8 raw, 4.09 MiB total; `library/previews/<id>.avif` — 320×240 AVIF previews rendered on the CC0 1.0 photo
`library/sample-hedge.webp` supplied by the site owner (2.33 MiB); `library/LICENSE` and `library/ATTRIBUTION.txt` (original attribution verbatim
plus the statement of changes). Selecting a look renders the 17³ table on the CC0 photo in the detail view, regenerates its exact `.cube` in the
browser (the button **Download the .cube for this look**; its sha256 matches `source.sha256`) and runs the normal rank/fit/export flow. Rebuild
the folder from the source zip with `python looktool/build_library.py --zip PATH --out docs/lut/library`.

The library is kept separate from Apache-2.0 code and CC BY-NC-SA model data. **Looks fitted from these tables are derivatives of CC BY-SA 4.0
material** and must be shared under CC BY-SA 4.0 with the same credit and a note of changes. Film brand names are descriptive only.

## Look pack builder (`panel.html`)

A second page, same rules (static, local, no upload). It is one flow, top to bottom:

1. **Import a LUT**: press **Choose file...** (`.cube` or Adobe Creative Profile `.xmp`), or drop the file anywhere on the page, or press one of the three CC0 sample chips.
   A dropped `.json` opens as a pack; a dropped photo becomes the preview picture.
2. **Pick a slot and name it**: the page ranks the four base picture modes against your LUT (best match preselected) and offers only the slots of the chosen base
   mode (the same-base rule). Name the look (live capacity counter, printable ASCII, no `@`) and choose its place in the menu ("after Gold200" and so on;
   "keep where it is" is the default).
3. **Add to pack**: the fit runs in Web Workers as soon as LUT and mode are known (a few seconds). The before/after divider shows the original (or the LUT
   target) against our camera model, on six reference scenes or on your own photo; **Add to pack** arms when the fit is done.

**Build firmware** (Export card): pick your own official firmware `OLY_E_113_1400_0000_0000.BIN` (or an unmodified v132 / v94 release image; any other file, for example an
image that already holds a look pack, is refused) and the page builds the card file itself: the public Python builder runs in a Web Worker with Pyodide
(WebAssembly, self-hosted in `pyodide/`, no CDN). The file is read locally and never uploaded; the result is byte-identical to the command line's. The zip you download
holds `DCOLYMP/E1139999.BIN`, `HOW-TO-FLASH.txt` and `NAME.omlook.zip` (the pack + the exact LUT files). To change or add looks later, **Open pack** that
`.omlook.zip` (or **Continue last pack**: the page remembers the last pack, with its LUTs, in this browser's IndexedDB), edit, and build again from the official
firmware; a built image is never used as a base.

**Your pack** is the Picture Mode list: i-Enhance (fixed first), the 18 look slots and the stock items (Vivid, Natural, Muted, Portrait, Monotone, Custom,
e-Portrait, Color Creator, ART1..12). Drag the grip, use the arrows, or press Alt+Up/Down on a focused row; edit a menu name in place (capacity counter per
slot); **Replace** imports another LUT into a slot, **Remove look** gives the stock look back. Slot 2 (Acros, monotone) can be renamed and moved, never
replaced. Hiding a look is **not available** (not proven on a camera; the builder refuses `hidden`).

**Export** holds the pack name, the base image release (sha1; selector defaults to v132, with v94 as the older release; uploading a release image selects it
automatically and a mismatch disables Build with a clear message), the live pack check, **Export pack** and the **build command** with a Copy button. Secondary:
**Open pack JSON** (top bar), **Copy share link** (the pack, deflate + base64url, in the URL fragment: this page never sends it anywhere; whoever you give the
link to gets the names, order and fitted numbers), **Reset pack**. A pack is a look file v2 with a `pack` key: `base` {name, sha1 of the exact release image},
`order`, `renames`, `looks[]`. Build on your PC:
`python looktool/om10mi_look.py --pack NAME.pack.json --base YOUR_IMAGE.BIN --out DIR --lut-dir DIR_OF_YOUR_LUTS`. The page checks the pack rules as it goes
(unique slots, slot 2 never replaced, names within capacity, order items valid, fit mode = slot base mode, 40-hex sha1);
`python looktool/lookfile/lookfile_check.py FILE` and the builder remain the authority. A pack holds no firmware bytes. Scores are model predictions.
Dark and light theme (Auto follows the system), phone and desktop layouts, keyboard operable; no external fonts, scripts or CDNs, so it works offline once loaded.
List manager and before/after divider ideas from the Caduceus Control Panel (cakelesscoder/caduceus-ep7, Apache-2.0); no code or data copied.

## What the result is, and is not

* Scores are **model predictions** (exposure-matched CIEDE2000 on a synthetic reference set), not camera results; the tone-lift gap between
  the page and the camera model is typically below 0.1 dE, field comparison with the real camera is the open check.
* One slot holds a 3x3 matrix, per-channel tone and a luma table; per-sector hue/saturation, grain, halation, 3D-LUT detail the matrix and
  curves cannot express are **not** transferred. The result is the closest look the slot can hold, not the LUT itself.
* Looks keep the base picture mode of the slot; the slot's name is rewritten in every menu and strip, and its two icons (unselected / selected) become one plain film roll without text (`--keep-icon` leaves the old icon, with its old label).
* No model other than the E-M10 Mark I. Never flash an image built for another model. Flashing is at your own risk.

## Licences and credits

* Page code: Apache-2.0 (`LICENSE`). Model numbers (`model-cm-v2-web1.json`) and look files made from them: CC BY-NC-SA 4.0 (`LICENSE-DATA`),
  credit "om10mi-mods, Meghnus, github.com/Meghnus/om10mi-mods".
* Samples `teal_orange`, `matte_fade`, `vivid_pop`: CC0 1.0.
* Look library `library/` (derived tables, previews, index): **CC BY-SA 4.0**, own `library/LICENSE` and `library/ATTRIBUTION.txt`; preview photo
  `sample-hedge.webp` CC0 1.0 by the site owner. This folder is separate from the Apache-2.0 code and the CC BY-NC-SA 4.0 model data.
* Your LUT stays yours. The look file stores its name, sha256 and the licence / credit you enter, never the LUT. A CC BY-SA table such as the
  Fuji film HaldCLUTs of the RawTherapee Film Simulation Collection (Pat David, Pavlov Dmitry, Michael Ezra and contributors, CC BY-SA 4.0) needs
  that credit and ShareAlike wherever you share the look file or numbers fitted from it.
* Olympus, OM-D, E-M10, Fujifilm and film names are trademarks of their owners, used only to describe compatibility or as look names.
  No affiliation with or endorsement by OM Digital Solutions.
