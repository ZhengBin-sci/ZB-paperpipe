#!/usr/bin/env python3
"""Export tagged Zotero image annotations to PNG files in a workspace folder.

Reads the Zotero local API (read-only), renders the PDF pages with the
WebPlotDigitizer digitize prepare command (PDF.js + headless Chrome, already in
this workspace), and crops each annotation rectangle at the requested scale.
Use --item-key for one parent item, or --collection-key with a collection key
or exact unique collection name for its top-level items (each item gets its
own output subdirectory).
Use --list-collections to print collection names and keys and exit.
Files are named after the annotation's tag(s); duplicates get a numeric suffix.
No Zotero data is modified.
"""
import argparse
import configparser
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

from PIL import Image

API = "http://127.0.0.1:23119"


def find_node():
    for key in ("NODE", "DSH_NODE"):
        value = os.environ.get(key)
        if value:
            return value
    found = shutil.which("node")
    if found:
        return found
    home = Path.home()
    for rel in (
        (".dsh", "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin", "node.exe"),
        (".dsh", "dsh-runtimes", "dsh-primary-runtime", "dependencies", "node", "bin", "node"),
    ):
        candidate = home.joinpath(*rel)
        if candidate.is_file():
            return str(candidate)
    return "node"


NODE = find_node()
WPD_ROOT = Path(
    os.environ.get("WPD_ROOT")
    or Path(__file__).resolve().parent.parent / "WebPlotDigitizer"
)


def node_available():
    return Path(NODE).is_file() or shutil.which(NODE) is not None


def same_annotation_crop(entry, annotation):
    old_rect = entry.get("rect")
    new_rect = annotation.get("rect")
    if not isinstance(old_rect, list) or not isinstance(new_rect, list) or len(old_rect) != len(new_rect):
        return False
    try:
        if any(abs(float(a) - float(b)) > 0.01 for a, b in zip(old_rect, new_rect)):
            return False
    except (TypeError, ValueError):
        return False
    return (
        entry.get("page_index") == annotation.get("page_index")
        and entry.get("attachment_key") == annotation.get("attachment_key")
    )


def get_json(path):
    req = urllib.request.Request(API + path, headers={"Zotero-API-Version": "3"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def find_zotero_data_dir():
    env_dir = os.environ.get("ZOTERO_DATA_DIR")
    if env_dir:
        return Path(env_dir)
    appdata = Path(os.environ.get("APPDATA", "")) / "Zotero" / "Zotero"
    ini = appdata / "profiles.ini"
    profile_dir = None
    if ini.exists():
        cp = configparser.ConfigParser()
        cp.read(ini, encoding="utf-8")
        for section in cp.sections():
            if section.startswith("Profile") and cp.get(section, "Default", fallback="0") == "1":
                rel = cp.get(section, "IsRelative", fallback="1") == "1"
                raw = cp.get(section, "Path", fallback="")
                profile_dir = (appdata / raw) if rel else Path(raw)
                break
    if profile_dir is not None:
        prefs = profile_dir / "prefs.js"
        if prefs.exists():
            text = prefs.read_text(encoding="utf-8", errors="ignore")
            m = re.search(r'user_pref\("extensions\.zotero\.dataDir",\s*"((?:\\.|[^"])*)"\)', text)
            if m:
                try:
                    return Path(json.loads('"' + m.group(1) + '"'))
                except Exception:
                    pass
    return Path.home() / "Zotero"


def collect_annotations(item_key):
    item = get_json(f"/api/users/0/items/{item_key}")
    data = item.get("data") if isinstance(item, dict) and "data" in item else item
    if not isinstance(data, dict):
        raise SystemExit(f"No such item: {item_key}")
    item_info = {
        "key": item.get("key", item_key),
        "title": data.get("title", ""),
        "date": data.get("date", ""),
        "creators": [
            (c.get("lastName") or c.get("name") or "").strip()
            for c in data.get("creators", [])
            if (c.get("lastName") or c.get("name"))
        ],
    }
    children = get_json(f"/api/users/0/items/{item_key}/children?limit=100")
    out = []
    for child in children:
        cd = child.get("data", {})
        if cd.get("itemType") != "attachment" or cd.get("contentType") != "application/pdf":
            continue
        att_key = child.get("key")
        filename = cd.get("filename")
        if not filename:
            continue
        start = 0
        while True:
            page = get_json(
                f"/api/users/0/items/{att_key}/children?itemType=annotation&limit=100&start={start}"
            )
            if not page:
                break
            for ann in page:
                ad = ann.get("data", {})
                if ad.get("annotationType") != "image":
                    continue
                pos = json.loads(ad.get("annotationPosition") or "{}")
                rects = pos.get("rects") or []
                if not rects:
                    continue
                tags = [t.get("tag", "") for t in ad.get("tags", []) if t.get("tag")]
                out.append(
                    {
                        "annotation_key": ann.get("key"),
                        "attachment_key": att_key,
                        "attachment_filename": filename,
                        "pdf_path": str(find_zotero_data_dir() / "storage" / att_key / filename),
                        "page_index": pos.get("pageIndex"),
                        "page_label": ad.get("annotationPageLabel", ""),
                        "rect": rects[0],
                        "tags": tags,
                        "comment": ad.get("annotationComment", ""),
                        "annotation": ad,
                    }
                )
            start += len(page)
            if len(page) < 100:
                break
    return item_info, out


def collect_collection_item_keys(collection_key):
    """Top-level parent item keys in a Zotero collection (direct items only)."""
    keys = []
    seen = set()
    start = 0
    while True:
        page = get_json(
            f"/api/users/0/collections/{collection_key}/items/top?format=json&limit=100&start={start}"
        )
        if not page:
            break
        for item in page:
            data = item.get("data", {})
            if data.get("itemType") in ("attachment", "note", "annotation"):
                continue
            key = item.get("key")
            if key and key not in seen:
                seen.add(key)
                keys.append(key)
        start += len(page)
        if len(page) < 100:
            break
    return keys


def collect_collections():
    collections = []
    start = 0
    while True:
        page = get_json(
            f"/api/users/0/collections?format=json&limit=100&start={start}"
        )
        if not page:
            break
        for item in page:
            data = item.get("data", {})
            collections.append(
                {"key": item.get("key", ""), "name": data.get("name", "")}
            )
        start += len(page)
        if len(page) < 100:
            break
    return collections


def resolve_collection(identifier):
    identifier = identifier.strip()
    collections = collect_collections()
    by_key = next((c for c in collections if c["key"] == identifier), None)
    if by_key is not None:
        return by_key
    matches = [c for c in collections if c["name"] == identifier]
    if len(matches) == 1:
        return matches[0]
    if not matches:
        raise SystemExit(f"No collection with key or name: {identifier}")
    choices = ", ".join(f"{c['name']} ({c['key']})" for c in matches)
    raise SystemExit(f"Ambiguous collection name {identifier!r}; use a key: {choices}")


def safe_name(text):
    text = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", text)
    text = text.strip().rstrip(". ")
    return text or "figure"


def export_item(item_key, out_dir, scale, only_tagged):
    item_info, annotations = collect_annotations(item_key)
    if only_tagged:
        annotations = [a for a in annotations if a["tags"]]
    if not annotations:
        print(f"SKIP {item_key}: no image annotations")
        return {
            "item": item_info,
            "status": "no-image-annotations",
            "new_files": 0,
            "total_files": 0,
        }

    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "manifest.json"
    previous = {}
    if manifest_path.exists():
        try:
            previous = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            previous = {}
    previous_entries = previous.get("files", []) if isinstance(previous, dict) else []
    previous_scale = previous.get("scale") if isinstance(previous, dict) else None
    scale_matches = previous_scale is None or abs(float(previous_scale) - scale) < 1e-9
    existing_by_key = {
        e.get("annotation_key"): e
        for e in previous_entries
        if isinstance(e, dict) and e.get("annotation_key") and e.get("file")
    }
    to_export = []
    for a in annotations:
        e = existing_by_key.get(a["annotation_key"])
        if (
            e is not None
            and (out_dir / e["file"]).is_file()
            and scale_matches
            and same_annotation_crop(e, a)
        ):
            e["tags"] = list(a["tags"])
            e["comment"] = a.get("comment", "")
            print(f"skip already exported: {e['file']} (annotation {a['annotation_key']})")
        else:
            if e is not None and (out_dir / e["file"]).is_file() and not same_annotation_crop(e, a):
                print(f"re-export changed annotation: {e['file']} (annotation {a['annotation_key']})")
            to_export.append(a)
    reexport_keys = {a["annotation_key"] for a in to_export}
    manifest_files = [e for e in previous_entries if e.get("annotation_key") not in reexport_keys]
    manifest = {"item": item_info, "scale": scale, "files": manifest_files}
    kept_files = {
        e.get("file")
        for e in manifest_files
        if isinstance(e, dict) and e.get("file")
    }
    for key in reexport_keys:
        old = existing_by_key.get(key)
        if old is None or not old.get("file") or old["file"] in kept_files:
            continue
        old_path = out_dir / old["file"]
        if old_path.is_file():
            old_path.unlink()
            print(f"removed old export: {old['file']} (annotation {key})")

    added_files = 0
    with tempfile.TemporaryDirectory(prefix="zotero-export-") as tmp:
        # One PDF is typical; render each attachment separately below.
        groups = {}
        for a in to_export:
            groups.setdefault(a["attachment_key"], []).append(a)
        for att_key, group in groups.items():
            pdf = Path(group[0]["pdf_path"])
            if not pdf.exists():
                print(f"SKIP missing PDF: {pdf}", file=sys.stderr)
                continue
            group_pages = sorted({int(a["page_index"]) + 1 for a in group})
            sub = Path(tmp) / att_key
            sub.mkdir(parents=True, exist_ok=True)
            render_cmd = [
                NODE,
                str(WPD_ROOT / "scripts" / "digitize" / "cli.js"),
                "prepare",
                str(pdf),
                "--out",
                str(sub),
                "--pages",
                ",".join(str(p) for p in group_pages),
                "--scale",
                f"{scale:g}",
            ]
            node_tmp = sub / "node-temp"
            node_tmp.mkdir(parents=True, exist_ok=True)
            render_env = dict(os.environ)
            render_env["TEMP"] = render_env["TMP"] = render_env["TMPDIR"] = str(node_tmp)
            subprocess.run(render_cmd, cwd=str(WPD_ROOT), check=True, env=render_env)
            render_manifest = json.loads((sub / "manifest.json").read_text(encoding="utf-8"))
            page_images = {int(e["page"]): Path(e["image"]) for e in render_manifest}
            for a in group:
                page_no = int(a["page_index"]) + 1
                image_path = page_images.get(page_no)
                if image_path is None or not image_path.exists():
                    print(f"SKIP missing rendered page: {a['annotation_key']} page {page_no}", file=sys.stderr)
                    continue
                img = Image.open(image_path)
                # Zotero stores PDF rects with a bottom-left origin; the rendered
                # page has y increasing downward, so flip y within the page.
                x0, y0, x1, y1 = a["rect"]
                page_h = img.height / scale
                box = (
                    max(0, min(img.width, int(round(x0 * scale)))),
                    max(0, min(img.height, int(round((page_h - y1) * scale)))),
                    max(0, min(img.width, int(round(x1 * scale)))),
                    max(0, min(img.height, int(round((page_h - y0) * scale)))),
                )
                crop = img.crop(box)
                tags = a["tags"]
                comment = (a.get("comment") or "").strip()
                if tags:
                    base = safe_name("_".join(tags))
                elif comment:
                    base = safe_name(comment)
                else:
                    base = safe_name(
                        f"{a['attachment_key']}_p{a['page_label'] or page_no}_{a['annotation_key']}"
                    )
                target = out_dir / f"{base}.png"
                n = 2
                while target.exists():
                    target = out_dir / f"{base}_{n}.png"
                    n += 1
                crop.save(target, format="PNG")
                added_files += 1
                manifest_files.append(
                    {
                        "file": target.name,
                        "tags": tags,
                        "comment": a.get("comment", ""),
                        "annotation_key": a["annotation_key"],
                        "attachment_key": a["attachment_key"],
                        "attachment_filename": a["attachment_filename"],
                        "page_index": a["page_index"],
                        "page_label": a["page_label"],
                        "rect": a["rect"],
                        "crop_box_px": list(box),
                        "size": [crop.width, crop.height],
                    }
                )
                print(f"{target.name}: tags={tags} page={a['page_index'] + 1} box={box} size={crop.width}x{crop.height}")

    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    total_files = len(manifest_files)
    print(f"item: {item_info['title']}")
    print(f"new {added_files} file(s), total {total_files} in {out_dir}")
    if added_files:
        status = "exported"
    elif total_files:
        status = "up-to-date"
    else:
        status = "no-exported-images"
    return {
        "item": item_info,
        "status": status,
        "new_files": added_files,
        "total_files": total_files,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    group = ap.add_mutually_exclusive_group(required=True)
    group.add_argument("--item-key", help="Zotero parent item key, e.g. GPA226EM")
    group.add_argument(
        "--collection-key",
        help="Zotero collection key or exact unique name; export its direct top-level items",
    )
    group.add_argument(
        "--list-collections",
        action="store_true",
        help="Print Zotero collection names and keys, then exit",
    )
    ap.add_argument("--out", help="Output directory (required unless --list-collections is used)")
    ap.add_argument("--scale", type=float, default=4.0, help="PDF render scale (default 4x, 288 dpi)")
    ap.add_argument("--only-tagged", action="store_true", help="Skip image annotations without tags")
    args = ap.parse_args()

    if args.list_collections:
        try:
            collections = collect_collections()
        except Exception as exc:
            raise SystemExit(f"Cannot read collections: {exc}")
        if not collections:
            print("No collections found")
            return
        width = max(len(c["name"]) for c in collections)
        for collection in sorted(
            collections, key=lambda c: (c["name"].lower(), c["key"])
        ):
            print(f"{collection['name'].ljust(width)}  ->  {collection['key']}")
        return

    if not args.out:
        ap.error("--out is required unless --list-collections is used")

    if not node_available():
        raise SystemExit(
            "Node.js not found. Install Node >=20 or set NODE (legacy: DSH_NODE) to its executable."
        )

    if args.item_key:
        result = export_item(args.item_key, Path(args.out), args.scale, args.only_tagged)
        if result["status"] == "no-image-annotations":
            raise SystemExit("No image annotations found")
        return

    try:
        collection = resolve_collection(args.collection_key)
        item_keys = collect_collection_item_keys(collection["key"])
    except Exception as exc:
        raise SystemExit(f"Cannot read collection {args.collection_key}: {exc}")

    base = Path(args.out)
    base.mkdir(parents=True, exist_ok=True)
    print(f"collection: {collection['name']} ({collection['key']})")
    print(f"items: {len(item_keys)}")

    rows = []
    errors = 0
    for index, item_key in enumerate(item_keys, start=1):
        print(f"[{index}/{len(item_keys)}] {item_key}")
        try:
            result = export_item(item_key, base / item_key, args.scale, args.only_tagged)
            rows.append(
                {
                    "item_key": item_key,
                    "title": result["item"].get("title", ""),
                    "status": result["status"],
                    "out_dir": item_key,
                    "new_files": result["new_files"],
                    "total_files": result["total_files"],
                }
            )
        except SystemExit as exc:
            errors += 1
            rows.append(
                {
                    "item_key": item_key,
                    "title": "",
                    "status": "error",
                    "out_dir": item_key,
                    "error": str(exc),
                }
            )
            print(f"ERROR {item_key}: {exc}", file=sys.stderr)
        except Exception as exc:
            errors += 1
            rows.append(
                {
                    "item_key": item_key,
                    "title": "",
                    "status": "error",
                    "out_dir": item_key,
                    "error": f"{type(exc).__name__}: {exc}",
                }
            )
            print(f"ERROR {item_key}: {type(exc).__name__}: {exc}", file=sys.stderr)

    summary_path = base / "collection.json"
    summary_path.write_text(
        json.dumps(
            {
                "collection": collection,
                "scale": args.scale,
                "only_tagged": args.only_tagged,
                "items": rows,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    counts = {}
    for row in rows:
        counts[row["status"]] = counts.get(row["status"], 0) + 1
    print(
        f"collection export finished: {len(rows)} item(s), "
        + ", ".join(f"{key}={value}" for key, value in sorted(counts.items()))
    )
    print(f"summary: {summary_path}")
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
