#!/usr/bin/env python3
"""build_library.py - build the web look library (docs/lut/library) from the Gianluca Ligori
HaldCLUT Lightroom profile collection (CC BY-SA 4.0, derived from the RawTherapee Film
Simulation Collection).

    python looktool/build_library.py --zip D:/Pribadi/LUT/Gianluca_Ligori_HaldCLUT_Collezione_Completa.zip \
        --photo sample_hedge_clean.jpg --out docs/lut/library --size 17

What it does (all local, no network):
  * decodes the embedded crs:RGBTable from every .xmp (looktool/lutimport/imp_xmp.py, MD5-checked);
  * resamples each 32^3 table trilinearly to 17^3 and quantizes to uint8 (reduces 2.9 MB per
    table to 14.7 kB; measured mean error 0.22 dE2000 on ref-syn-1, far below the fit error);
  * writes the tables as raw uint8 bytes in .cube order (red fastest) to tables/<id>.tbl;
  * takes the site owner's CC0 preview photograph (--photo, or the existing sample-hedge.webp),
    saves a 640x480 copy as sample-hedge.webp (metadata stripped) for the live detail view and
    renders each look's 320x240 AVIF card preview by applying its table in display sRGB;
  * writes index.json (categories, metadata, table/preview paths, sample photo), ATTRIBUTION.txt
    (the original attribution text verbatim plus our changes note) and keeps the licence file.

The HaldCLUT source is sRGB display-referred (RawTherapee Film Simulation Collection); the
library therefore declares space "display". The XMP footer declares Adobe RGB / gamma 2.2,
and the repo importer assumes ProPhoto for XMP; neither is the source space of these tables.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import zipfile

import numpy as np
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "lutimport"))
import imp_xmp
from lutcore import Lut

CATEGORY_ORDER = [
    ("Fujifilm (Color)", "fujifilm-color", "Fujifilm Colour"),
    ("Kodak (Color)", "kodak-color", "Kodak Colour"),
    ("Polaroid", "polaroid", "Polaroid"),
    ("Creative & Altro", "creative-altro", "Creative & Altro"),
    ("Fujifilm (B&W)", "fujifilm-bw", "Fujifilm B&W"),
    ("Kodak (B&W)", "kodak-bw", "Kodak B&W"),
    ("Ilford", "ilford", "Ilford"),
    ("Agfa", "agfa", "Agfa"),
    ("Rollei", "rollei", "Rollei"),
    ("Lomography", "lomography", "Lomography"),
]
FOLDER_PREFIX = "Gianluca Ligori Film - "
CAT_BY_FOLDER = {FOLDER_PREFIX + f: (cid, cname) for f, cid, cname in CATEGORY_ORDER}

CREDIT = ("Film simulation LUTs from the RawTherapee Film Simulation Collection (CC BY-SA 4.0), "
          "converted to Lightroom profiles and organised by Gianluca Ligori "
          "(IG @idrossidodisodio and @things.eye.c).")
CREDIT_SHORT = "CC BY-SA 4.0 - RawTherapee Film Simulation Collection; XMP by Gianluca Ligori"
CHANGES = """

------------------------------------------------------------------------------
Changes made for the OM10MI look builder (2026-12-20), CC BY-SA 4.0
------------------------------------------------------------------------------
- Decoded the embedded RGB lookup table (crs:RGBTable / crs:Table_<md5>) of each
  Lightroom Look profile with our own reader (looktool/lutimport/imp_xmp.py, MD5
  self-checked). No change to the sample values.
- Resampled each 32x32x32 table trilinearly to 17x17x17 and quantized the samples to
  8 bits per channel (uint8 raw, .cube order, red fastest); stored in tables/<id>.tbl.
- Wrote index.json (names, category folders, preview/table paths, grid and licence).
- Preview photograph sample-hedge.webp: CC0 1.0, supplied and released for this use by the
  site owner (Meghnus). Resized from the original to 640x480; all metadata stripped. No
  other photograph is used.
- Generated preview images (previews/<id>.avif, 320x240) by applying each table, in display
  sRGB, to a downscaled copy of sample-hedge.webp. The larger detail view on the page is
  rendered live from the same 640x480 photo and the table.
- The web page converts a selected table back to a standard .cube file in the browser
  and feeds it through the normal look-builder flow.
Nothing in this folder is firmware. Please keep the CC BY-SA 4.0 licence, this
attribution and the statement of changes with any copy or further derivative.
"""


def slugify(s):
    s = s.lower()
    s = s.replace("+++", " plus3 ").replace("++", " plus2 ").replace("+", " plus ")
    s = s.replace("--", " minus2 ").replace("-", " ")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "look"


# ---- table helpers ---------------------------------------------------------------------------------------------------
def resample_u8(lut, n):
    s = np.linspace(0, 1, n)
    B, G, R = np.meshgrid(s, s, s, indexing="ij")          # [b][g][r], r fastest = .cube order
    rgb = np.stack([R.ravel(), G.ravel(), B.ravel()], -1)
    n0 = lut.n
    D = np.asarray(lut.data, float).reshape(n0, n0, n0, 3)
    p = np.clip(rgb, 0, 1) * (n0 - 1)
    i0 = np.minimum(p.astype(int), n0 - 2)
    f = p - i0
    r0, g0, b0 = i0[:, 0], i0[:, 1], i0[:, 2]
    fr, fg, fb = f[:, 0:1], f[:, 1:2], f[:, 2:3]

    def at(dr, dg, db):
        return D[b0 + db, g0 + dg, r0 + dr]
    c00 = at(0, 0, 0) * (1 - fr) + at(1, 0, 0) * fr
    c10 = at(0, 1, 0) * (1 - fr) + at(1, 1, 0) * fr
    c01 = at(0, 0, 1) * (1 - fr) + at(1, 0, 1) * fr
    c11 = at(0, 1, 1) * (1 - fr) + at(1, 1, 1) * fr
    v = (c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb
    return np.clip(np.round(np.clip(v, 0, 1) * 255), 0, 255).astype(np.uint8)


def apply_u8(grid, n, rgb):
    D = grid.astype(np.float64).reshape(n, n, n, 3) / 255.0
    p = np.clip(rgb, 0, 1) * (n - 1)
    i0 = np.minimum(p.astype(int), n - 2)
    f = p - i0
    r0, g0, b0 = i0[:, 0], i0[:, 1], i0[:, 2]
    fr, fg, fb = f[:, 0:1], f[:, 1:2], f[:, 2:3]

    def at(dr, dg, db):
        return D[b0 + db, g0 + dg, r0 + dr]
    c00 = at(0, 0, 0) * (1 - fr) + at(1, 0, 0) * fr
    c10 = at(0, 1, 0) * (1 - fr) + at(1, 1, 0) * fr
    c01 = at(0, 0, 1) * (1 - fr) + at(1, 0, 1) * fr
    c11 = at(0, 1, 1) * (1 - fr) + at(1, 1, 1) * fr
    return np.clip((c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb, 0, 1)


def is_mono(grid, n):
    g = np.linspace(0, 1, 9)
    B, G, R = np.meshgrid(g, g, g, indexing="ij")
    rgb = np.stack([R.ravel(), G.ravel(), B.ravel()], -1)
    out = apply_u8(grid, n, rgb)
    chroma = np.max(out, axis=1) - np.min(out, axis=1)
    return bool(chroma.max() < 0.02)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", required=True)
    ap.add_argument("--photo", help="site owner's CC0 preview photograph (first build; later builds reuse sample-hedge.webp)")
    ap.add_argument("--out", default=os.path.join(HERE, "..", "docs", "lut", "library"))
    ap.add_argument("--size", type=int, default=17)
    args = ap.parse_args()
    out = os.path.abspath(args.out)
    n = args.size
    os.makedirs(os.path.join(out, "tables"), exist_ok=True)
    prev_dir = os.path.join(out, "previews")
    os.makedirs(prev_dir, exist_ok=True)
    for old in os.listdir(prev_dir):
        if old.endswith((".webp", ".avif")):
            os.remove(os.path.join(prev_dir, old))
    sample_path = os.path.join(out, "sample-hedge.webp")
    if args.photo:
        src = ImageOps.fit(Image.open(args.photo).convert("RGB"), (640, 480), method=Image.LANCZOS)
        src.save(sample_path, "WEBP", quality=78, method=6)
        print("sample photo ->", sample_path, os.path.getsize(sample_path), "bytes")
    if not os.path.exists(sample_path):
        raise SystemExit("--photo is needed on the first build (a 640x480 sample-hedge.webp must exist)")
    sample = Image.open(sample_path).convert("RGB")
    card_base = np.asarray(sample.resize((320, 240), Image.LANCZOS), np.float32) / 255.0
    card_flat = card_base.reshape(-1, 3)

    z = zipfile.ZipFile(args.zip)
    names = [x for x in z.namelist() if x.endswith(".xmp")]
    by_cat = {}
    for x in names:
        folder, fn = x.rsplit("/", 1)
        if folder not in CAT_BY_FOLDER:
            raise SystemExit("unknown folder: " + folder)
        by_cat.setdefault(folder, []).append((fn[:-4], x))
    order = {FOLDER_PREFIX + f: i for i, (f, _, _) in enumerate(CATEGORY_ORDER)}
    looks = []
    cats = []
    used = set()
    total_table = 0
    total_prev = 0
    for folder in sorted(by_cat, key=lambda f: order[f]):
        cid, cname = CAT_BY_FOLDER[folder]
        entries = sorted(by_cat[folder], key=lambda e: e[0].lower())
        cat_looks = []
        for name, member in entries:
            txt = z.read(member).decode("utf-8", errors="replace")
            nm, digest, lut, ok, amt = imp_xmp.parse_profile(txt)
            if not ok:
                raise SystemExit("MD5 self-check failed: " + member)
            if lut.n != 32:
                raise SystemExit("unexpected grid size %d in %s" % (lut.n, member))
            grid = resample_u8(lut, n).reshape(-1)                     # uint8, r fastest
            base_id = slugify(name)
            lid = base_id
            k = 2
            while lid in used or (cid + "--" + lid) in used:
                lid = base_id + "-" + str(k)
                k += 1
            used.add(lid)
            fid = cid + "--" + lid
            tpath = "tables/" + fid + ".tbl"
            ppath = "previews/" + fid + ".avif"
            with open(os.path.join(out, tpath), "wb") as fh:
                fh.write(grid.tobytes())
            rgb = apply_u8(grid, n, card_flat).reshape(240, 320, 3)
            im = Image.fromarray(np.clip(np.round(rgb * 255), 0, 255).astype(np.uint8), "RGB")
            im.save(os.path.join(out, ppath), "AVIF", quality=32, speed=4)
            mono = is_mono(grid, n)
            tile = {"id": fid, "name": name, "category": cid, "mono": mono, "grid": n,
                    "table": tpath, "preview": ppath, "table_bytes": int(grid.nbytes),
                    "table_sha256": hashlib.sha256(grid.tobytes()).hexdigest(),
                    "native_md5": digest}
            looks.append(tile)
            cat_looks.append(tile)
            total_table += grid.nbytes
            total_prev += os.path.getsize(os.path.join(out, ppath))
            if len(looks) % 25 == 0:
                print("processed", len(looks), "/", len(names), flush=True)
        cats.append({"id": cid, "name": cname, "folder": folder, "count": len(cat_looks),
                     "mono": all(x["mono"] for x in cat_looks)})
    index = {
        "format": "om10mi-look-library",
        "version": 1,
        "name": "Film Look Library",
        "grid": n,
        "encoding": "uint8",
        "space": "display",
        "licence": "CC BY-SA 4.0",
        "licence_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "credit": CREDIT,
        "credit_short": CREDIT_SHORT,
        "changes": "Decoded XMP RGB tables (32^3) and resampled to 17^3 uint8; card previews 320x240 AVIF of each table applied in display sRGB to a 640x480 downscale of the owner-supplied CC0 photo sample-hedge.webp; see ATTRIBUTION.txt.",
        "source": "Gianluca Ligori HaldCLUT Collezione Completa (291 Lightroom Look profiles, derived from the RawTherapee Film Simulation Collection)",
        "sample": {"file": "sample-hedge.webp", "width": 640, "height": 480, "licence": "CC0 1.0",
                   "credit": "Preview photograph supplied and released CC0 1.0 by the site owner (Meghnus) for this use; resized to 640x480, all metadata stripped."},
        "preview_w": 320, "preview_h": 240,
        "categories": cats,
        "looks": looks,
    }
    with open(os.path.join(out, "index.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(index, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    attr = z.read("ATTRIBUTION_CC-BY-SA-4.0.txt").decode("utf-8", errors="replace")
    with open(os.path.join(out, "ATTRIBUTION.txt"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(attr.rstrip() + "\n" + CHANGES)
    print("looks", len(looks), "categories", len(cats))
    print("tables", round(total_table / 1048576, 2), "MiB raw; previews", round(total_prev / 1048576, 2), "MiB")
    print("index", os.path.getsize(os.path.join(out, "index.json")), "bytes")


if __name__ == "__main__":
    main()
