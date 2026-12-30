#!/usr/bin/env python3
"""Build compact per-figure packets for a semi-AI digitization pilot.

For each --case "name=image" this copies the image into a packet directory,
attaches the matching Zotero export metadata from manifest.json, and records
WPD's candidate line/tick and color analysis. The AI planning step only needs
these packets; it never has to reopen the PDF or the full export tree.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image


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


def read_manifest_metadata(image_path):
    manifest_path = image_path.parent / "manifest.json"
    if not manifest_path.is_file():
        return {}
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    entry = next(
        (e for e in manifest.get("files", []) if e.get("file") == image_path.name),
        None,
    )
    if entry is None:
        return {}
    return {
        "item": manifest.get("item", {}),
        "annotation": entry,
    }


def run_wpd_capture(cmd, out_path):
    """Run WPD CLI with a disposable temp profile; keep only non-empty stderr."""
    with tempfile.TemporaryDirectory(prefix="dshplot-wpd-") as tmp:
        env = dict(os.environ)
        env["TEMP"] = env["TMP"] = env["TMPDIR"] = tmp
        proc = subprocess.run(
            cmd,
            cwd=str(WPD_ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )
    out_path.write_text(proc.stdout or "", encoding="utf-8")
    err = (proc.stderr or "").strip()
    err_path = out_path.with_suffix(".stderr.txt")
    if err:
        err_path.write_text(err + "\n", encoding="utf-8")
    elif err_path.exists():
        err_path.unlink()
    return proc


def run_wpd_lines(image_path, out_path):
    cmd = [
        NODE,
        str(WPD_ROOT / "scripts" / "digitize" / "cli.js"),
        "lines",
        str(image_path),
    ]
    proc = run_wpd_capture(cmd, out_path)
    if proc.returncode != 0:
        print(f"WARN: lines failed for {image_path.name} (exit {proc.returncode})", file=sys.stderr)
    return proc.returncode, (proc.stderr or "").strip()


def run_wpd_colors(image_path, out_path):
    cmd = [
        NODE,
        str(WPD_ROOT / "scripts" / "digitize" / "cli.js"),
        "colors",
        str(image_path),
        "--top",
        "12",
    ]
    proc = run_wpd_capture(cmd, out_path)
    if proc.returncode != 0:
        print(f"WARN: colors failed for {image_path.name} (exit {proc.returncode})", file=sys.stderr)
    return proc.returncode, (proc.stderr or "").strip()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--out",
        default="digitized/pilot-20261216",
        help="Packet root directory (default: digitized/pilot-20261216)",
    )
    ap.add_argument(
        "--case",
        action="append",
        required=True,
        metavar="NAME=IMAGE",
        help="Add one case, e.g. simple_clear=zotero-figures/00_Inbox/.../figure.png",
    )
    args = ap.parse_args()

    if not (Path(NODE).is_file() or shutil.which(NODE)):
        raise SystemExit("Node.js not found; set NODE or install Node >=20.")
    if not (WPD_ROOT / "scripts" / "digitize" / "cli.js").is_file():
        raise SystemExit(f"WPD CLI not found under {WPD_ROOT}")

    out_root = Path(args.out).expanduser().resolve()
    out_root.mkdir(parents=True, exist_ok=True)

    for spec in args.case:
        if "=" not in spec:
            ap.error("--case must be NAME=IMAGE")
        name, raw_image = spec.split("=", 1)
        name = name.strip()
        if not name or "/" in name or "\\" in name or name in (".", ".."):
            ap.error(f"invalid case name: {name!r}")
        source = Path(raw_image.strip()).expanduser().resolve()
        if not source.is_file():
            raise SystemExit(f"image not found: {source}")

        packet_dir = out_root / name
        packet_dir.mkdir(parents=True, exist_ok=True)
        image_out = packet_dir / "image.png"
        shutil.copy2(source, image_out)

        with Image.open(image_out) as img:
            width, height = img.size

        meta = read_manifest_metadata(source)
        annotation = meta.get("annotation", {})
        item = meta.get("item", {})

        lines_out = packet_dir / "candidates-lines.txt"
        colors_out = packet_dir / "candidates-colors.json"
        line_rc, line_err = run_wpd_lines(image_out, lines_out)
        color_rc, color_err = run_wpd_colors(image_out, colors_out)

        packet = {
            "case": name,
            "source": {
                "image": str(source),
                "item_key": item.get("key") or (source.parent.name),
                "item_title": item.get("title", ""),
                "item_date": item.get("date", ""),
                "creators": item.get("creators", []),
                "tag": annotation.get("tags", []),
                "comment": annotation.get("comment", ""),
                "annotation_key": annotation.get("annotation_key", ""),
                "attachment_key": annotation.get("attachment_key", ""),
                "attachment_filename": annotation.get("attachment_filename", ""),
                "page_index": annotation.get("page_index"),
                "page_label": annotation.get("page_label", ""),
                "rect": annotation.get("rect"),
            },
            "image": {
                "file": image_out.name,
                "width": width,
                "height": height,
            },
            "candidates": {
                "lines_file": lines_out.name,
                "colors_file": colors_out.name,
                "lines_exit": line_rc,
                "colors_exit": color_rc,
                "lines_stderr": line_err[:2000],
                "colors_stderr": color_err[:2000],
            },
        }
        (packet_dir / "packet.json").write_text(
            json.dumps(packet, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(f"{name}: {source.name} -> {packet_dir} ({width}x{height})")
        if line_rc or color_rc:
            print(f"  WPD candidate command exit: lines={line_rc}, colors={color_rc}", file=sys.stderr)


if __name__ == "__main__":
    main()
