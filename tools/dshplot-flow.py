#!/usr/bin/env python3
"""Simplified DSHPlot LTS flow: prep a figure, let the AI fill a small recipe.json,
then finish (spec, WPD extraction, CSV, project, validation).

Two commands per figure:

    uv run python tools/dshplot-flow.py prep --item-key KEY --tag 图5
    uv run python tools/dshplot-flow.py prep --image zotero-figures/00_Inbox/ITEM_KEY
    # AI edits <case>/recipe.json only
    uv run python tools/dshplot-flow.py finish <export dir>/digitized/图5

--image accepts an already exported image file or folder. A folder prepares
all its exported images unless --tag picks one. By default, working folders
live with the image in <export dir>/digitized/<figure stem>; --out can
still override that location.

The complete workflow reuses prep, writes a full spec.json by hand, then runs
finish <case> --from-spec to extract, save the WPD project, and validate.

The script fills in what it can detect: axis calibration from WPD's candidate
lines, a plot box, bars, and narrow excludes over the bar/error-bar centres
(so WPD's bar algorithm sees one bar per category).  The AI only supplies
chart type, tick values/labels, category labels, and series names/colors.
"""
from __future__ import annotations

import argparse
import importlib.util
import itertools
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"
WPD_ROOT = Path(os.environ.get("WPD_ROOT") or ROOT / "WebPlotDigitizer")
PROJECTS = ROOT / "projects"
NAME_RE = re.compile(r"[^A-Za-z0-9 _.+()\-]+")
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".bmp", ".webp", ".gif", ".tif", ".tiff"}


def find_node() -> str:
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


def load_packet_module():
    path = TOOLS / "figure-packets.py"
    spec = importlib.util.spec_from_file_location("dshplot_figure_packets", path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load {path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def env_with_temp(temp_dir):
    temp_dir = Path(temp_dir)
    temp_dir.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    env["TEMP"] = env["TMP"] = env["TMPDIR"] = str(temp_dir)
    return env


def run_cmd(cmd, cwd=None, check=True, env=None):
    proc = subprocess.run(
        cmd,
        cwd=str(cwd) if cwd else None,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    if check and proc.returncode != 0:
        text = "\n".join((proc.stderr or proc.stdout or "").strip().splitlines()[-12:])
        raise SystemExit(f"command failed ({proc.returncode}): {text}")
    return proc


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def sanitize_name(raw: str) -> str:
    name = NAME_RE.sub("_", str(raw or "").strip())
    name = re.sub(r"_+", "_", name).strip(" ._")
    return name or "figure"


PROJECT_SUFFIXES = (".tar.gz", ".tgz", ".tar", ".json")


def safe_project_segment(raw: str) -> str:
    """A single safe folder/file segment for the projects tree (Unicode kept)."""
    segment = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", str(raw or "")).strip(" .")
    return segment or "figure"


def normalize_project_relpath(raw: str) -> str:
    """User override like \\00_Inbox\\VADBP69S\\图5 or 00_Inbox/VADBP69S/图5.tar.gz."""
    value = str(raw or "").strip().replace("\\", "/").strip("/")
    if not value:
        raise SystemExit("--project-relpath: give a path relative to projects, e.g. 00_Inbox/VADBP69S/图5.tar.gz")
    parts = [p for p in value.split("/") if p]
    if any(p in (".", "..") for p in parts):
        raise SystemExit("--project-relpath: relative path must not contain . or .. segments")
    if not parts[-1].lower().endswith(PROJECT_SUFFIXES):
        parts[-1] += ".tar.gz"
    return "/".join(safe_project_segment(p) for p in parts)


def default_project_relpath(case_dir: Path, spec_name: str) -> str:
    """Mirror the export tree: zotero-figures/00_Inbox/<key>/<tag>.png ->
    projects/00_Inbox/<key>/<tag>.tar.gz.  The case's own place under
    zotero-figures is preferred (the packet source may point to an older,
    moved export folder); the packet source is the fallback for cases stored
    elsewhere."""
    case_dir = case_dir.resolve()
    exports_root = (ROOT / "zotero-figures").resolve()
    try:
        rel = case_dir.relative_to(exports_root)
        parts = list(rel.parts)
        if "digitized" in parts:
            # .../<collection>/<item>/digitized/<figure> -> .../<collection>/<item>/<figure>
            idx = len(parts) - 1 - parts[::-1].index("digitized")
            parts = parts[:idx] + [case_dir.name]
        if parts:
            return "/".join(safe_project_segment(p) for p in parts) + ".tar.gz"
    except ValueError:
        pass
    packet_path = case_dir / "packet.json"
    if packet_path.is_file():
        try:
            source = Path(read_json(packet_path).get("source", {}).get("image", "")).expanduser().resolve()
            rel = source.relative_to(exports_root)
            parts = list(rel.parts[:-1]) + [source.stem]
            if parts:
                return "/".join(safe_project_segment(p) for p in parts) + ".tar.gz"
        except (OSError, ValueError, json.JSONDecodeError, TypeError):
            pass
    return safe_project_segment(spec_name) + ".tar.gz"


def resolve_project_target(projects_dir: Path, relpath: str) -> Path:
    target = (projects_dir / Path(*relpath.split("/"))).resolve()
    try:
        target.relative_to(projects_dir.resolve())
    except ValueError:
        raise SystemExit(f"project path escapes projects dir: {relpath}")
    return target


def select_export_images(folder: Path, tag=None):
    """Return (image_path, manifest_entry) pairs for a Zotero export folder."""
    folder = folder.resolve()
    manifest = {}
    manifest_path = folder / "manifest.json"
    if manifest_path.is_file():
        try:
            manifest = read_json(manifest_path)
        except Exception as exc:
            print(f"WARN: could not read {manifest_path}: {exc}", file=sys.stderr)

    records = []
    seen = set()
    entries = manifest.get("files") if isinstance(manifest, dict) else None
    for entry in entries or []:
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("file") or "").strip()
        if not name:
            continue
        path = folder / name
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES and path.name.casefold() not in seen:
            records.append((path.resolve(), entry))
            seen.add(path.name.casefold())
    for path in sorted(folder.iterdir(), key=lambda p: p.name.casefold()):
        if (
            path.is_file()
            and path.suffix.lower() in IMAGE_SUFFIXES
            and path.name.casefold() not in seen
        ):
            records.append((path.resolve(), {}))
            seen.add(path.name.casefold())

    if tag:
        tag = str(tag)
        matched = [
            record
            for record in records
            if tag == record[0].stem
            or tag in [str(value) for value in record[1].get("tags") or []]
        ]
        if not matched:
            available = ", ".join(
                f"{path.name} ({','.join(str(t) for t in entry.get('tags') or [])})"
                for path, entry in records
            ) or "(none)"
            raise SystemExit(f"tag {tag!r} not found in {folder}; available: {available}")
        return matched[:1]
    if not records:
        raise SystemExit(f"no image files found in {folder}")
    return records


def figure_label_from_stem(stem: str) -> str:
    label = re.sub(r"^(?:图|圖|figure|fig\.?)\s*", "fig", str(stem), flags=re.IGNORECASE)
    label = re.sub(r"[^A-Za-z0-9]+", "_", label).strip("_")
    return label or "figure"


def default_recipe_name(source: Path, meta) -> str:
    item = meta.get("item") if isinstance(meta, dict) else None
    item = item if isinstance(item, dict) else {}
    creators = item.get("creators") or []
    author = re.sub(r"[^A-Za-z0-9]+", "", str(creators[0])) if creators else ""
    match = re.search(r"(?:19|20)\d{2}", str(item.get("date") or ""))
    year = match.group(0) if match else ""
    prefix = author + year
    parts = [prefix] if prefix else []
    parts.append(figure_label_from_stem(source.stem))
    if not author and not match:
        key = re.sub(r"[^A-Za-z0-9]+", "", str(item.get("key") or ""))
        if key:
            parts.insert(0, key)
    return sanitize_name("_".join(parts))


def unique_name(base: str, used: set) -> str:
    candidate = base
    number = 2
    while candidate.casefold() in used:
        candidate = f"{base}_{number}"
        number += 1
    used.add(candidate.casefold())
    return candidate


def parse_color(value):
    if isinstance(value, (list, tuple)) and len(value) == 3:
        rgb = tuple(int(round(float(v))) for v in value)
    else:
        m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(value or "").strip())
        if not m:
            raise SystemExit(f"bad colour {value!r}; use #rrggbb or [r,g,b]")
        v = int(m.group(1), 16)
        rgb = ((v >> 16) & 255, (v >> 8) & 255, v & 255)
    if any(v < 0 or v > 255 for v in rgb):
        raise SystemExit(f"bad colour {value!r}")
    return rgb


def hex_color(rgb) -> str:
    return "#%02x%02x%02x" % tuple(rgb)


# Recipe error bar options use snake_case; the spec uses camelCase.
ERROR_OPTION_KEYS = {
    "color": "color",
    "distance": "distance",
    "directions": "directions",
    "window": "window",
    "bridge": "bridge",
    "gap": "gap",
    "minRun": "minRun",
    "min_run": "minRun",
    "maxLength": "maxLength",
    "max_length": "maxLength",
    "capMinWidth": "capMinWidth",
    "cap_min_width": "capMinWidth",
    "capWindow": "capWindow",
    "cap_window": "capWindow",
    "capSearch": "capSearch",
    "cap_search": "capSearch",
    "minInner": "minInner",
    "min_inner": "minInner",
    "optional": "optional",
}
ERROR_DIRECTIONS = {
    "auto": "auto",
    "both": "both",
    "upper": "upper",
    "plus": "upper",
    "lower": "lower",
    "minus": "lower",
}


def error_axis_config(value, label: str):
    """Normalise one axis' error-bar settings to spec camelCase keys."""
    if value is True:
        return {}
    if isinstance(value, str):
        return {"color": value}
    if not isinstance(value, dict):
        raise SystemExit(
            f"{label}: use true, a colour like '#000000', or an object such as "
            '{"color":"#000000","distance":210,"directions":"auto"}'
        )
    out = {}
    for key, val in value.items():
        canonical = ERROR_OPTION_KEYS.get(key)
        if canonical is None:
            raise SystemExit(
                f"{label}: unknown error bar option {key!r}; allowed: "
                + ", ".join(sorted(ERROR_OPTION_KEYS))
            )
        if canonical == "directions":
            direction = ERROR_DIRECTIONS.get(str(val).strip().lower())
            if direction is None:
                raise SystemExit(f"{label}.directions: use auto, both, upper or lower")
            val = direction
        elif canonical == "color":
            parse_color(val)
        out[canonical] = val
    return out


def normalize_error_bars(value, chart: str, label: str):
    """Recipe error_bars -> {axis: config}. Bar charts only have a y value axis."""
    if value is None or value is False:
        return {}
    axes = {}
    if value is True:
        axes = {"y": {}}
    elif isinstance(value, str):
        for part in re.split(r"[\s,+]+", value.strip()):
            key = part.lower()
            if key in ("both", "xy"):
                axes.update({"x": {}, "y": {}})
            elif key in ("x", "y"):
                axes[key] = {}
            elif key:
                raise SystemExit(f"{label}: use x, y or both (got {part!r})")
    elif isinstance(value, (list, tuple)):
        for part in value:
            key = str(part).strip().lower()
            if key not in ("x", "y"):
                raise SystemExit(f"{label}: list entries must be 'x' or 'y' (got {part!r})")
            axes[key] = {}
    elif isinstance(value, dict):
        for axis, val in value.items():
            if axis not in ("x", "y"):
                raise SystemExit(
                    f"{label}: use keys x and/or y, e.g. "
                    '{"y":{"color":"#000000","distance":210}}'
                )
            if val is None or val is False:
                continue
            axes[axis] = error_axis_config(val, f"{label}.{axis}")
    else:
        raise SystemExit(
            f"{label}: use true, 'y', ['x','y'] or "
            '{"x": {...}, "y": {...}}'
        )
    if chart == "bar" and "x" in axes:
        raise SystemExit(f"{label}: bar charts only support y error bars (the value axis)")
    return axes


def merge_error_bars(base: dict, override: dict):
    merged = {axis: dict(cfg) for axis, cfg in base.items()}
    for axis, cfg in override.items():
        merged[axis] = {**merged.get(axis, {}), **cfg}
    return merged


def series_error_bars(recipe: dict, item: dict, chart: str, label: str):
    """Top-level recipe.error_bars applies to all series; a series can override per axis."""
    raw_base = recipe.get("error_bars")
    base = normalize_error_bars(raw_base, chart, "recipe.error_bars") if raw_base is not None else {}
    if "error_bars" not in item:
        return base
    raw_item = item.get("error_bars")
    if raw_item is None or raw_item is False:
        return {}
    return merge_error_bars(base, normalize_error_bars(raw_item, chart, f"{label}.error_bars"))


def parse_candidate_lines(path: Path):
    horizontal, vertical = [], []
    if not path.is_file():
        return horizontal, vertical
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line.startswith("{"):
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(obj, dict):
            continue
        if "x" in obj and "y0" in obj:
            vertical.append(obj)
        elif "y" in obj and "x0" in obj:
            horizontal.append(obj)
    return horizontal, vertical


def line_ticks(line, vertical: bool):
    keys = ("ticksLeft", "ticksRight") if vertical else ("ticksBelow", "ticksAbove")
    ticks = []
    for key in keys:
        for t in line.get(key) or []:
            if isinstance(t, (list, tuple)) and len(t) >= 2:
                ticks.append((float(t[0]), float(t[1])))
    return ticks


def ordered_ticks(ticks, vertical: bool):
    key = (lambda t: t[1]) if vertical else (lambda t: t[0])
    ordered = sorted(ticks, key=key, reverse=vertical)
    out = []
    for tick in ordered:
        if out and abs(key(tick) - key(out[-1])) < 0.75:
            continue
        out.append(tick)
    return out


def pick_axis(lines, vertical: bool):
    best = None
    for line in lines:
        if line.get("style") != "dark":
            continue
        ticks = line_ticks(line, vertical)
        if len(ticks) < 2:
            continue
        tie = -float(line.get("x", 0)) if vertical else float(line.get("y", 0))
        key = (len(ticks), float(line.get("length", 0)), tie)
        if best is None or key > best[0]:
            best = (key, line, ticks)
    if best is None:
        return None, []
    return best[1], best[2]


def pick_x_axis_any(lines):
    line, ticks = pick_axis(lines, False)
    if line is not None:
        return line, ticks
    dark = [ln for ln in lines if ln.get("style") == "dark"]
    if not dark:
        return None, []
    line = max(dark, key=lambda ln: (float(ln.get("y", 0)), float(ln.get("length", 0))))
    return line, line_ticks(line, False)


def numeric_values(values, label: str):
    if not isinstance(values, list) or len(values) < 2:
        raise SystemExit(f"recipe.{label}: give at least two tick values")
    out = []
    for value in values:
        try:
            out.append(float(value))
        except (TypeError, ValueError):
            raise SystemExit(f"recipe.{label}: values must be numbers")
    if any(b <= a for a, b in zip(out, out[1:])):
        raise SystemExit(f"recipe.{label}: values must increase in the order given (bottom->top / left->right)")
    return out


def tick_positions(ordered, values, vertical: bool, log: bool, label: str):
    key = (lambda t: t[1]) if vertical else (lambda t: t[0])
    if len(ordered) < len(values):
        raise SystemExit(
            f"{label}: detected {len(ordered)} ticks but got {len(values)} tick values; "
            "fix the recipe tick values or give explicit *_tick_px"
        )
    if len(ordered) == len(values):
        return ordered
    vals = np.asarray(values, dtype=float)
    if log:
        if any(v <= 0 for v in vals):
            raise SystemExit(f"{label}: log axis needs positive tick values")
        vals = np.log10(vals)
    positions = np.asarray([key(t) for t in ordered], dtype=float)
    k = len(values)
    n = len(ordered)
    if math.comb(n, k) > 20000:
        idx = np.round(np.linspace(0, n - 1, k)).astype(int)
        return [ordered[i] for i in idx]
    best = None
    for combo in itertools.combinations(range(n), k):
        p = positions[list(combo)]
        a = np.column_stack([np.ones(k), vals])
        coef, *_ = np.linalg.lstsq(a, p, rcond=None)
        residual = p - a @ coef
        score = float(np.max(np.abs(residual)))
        span = float(abs(p[-1] - p[0]))
        rank = (round(score, 3), -span)
        if best is None or rank < best[0]:
            best = (rank, combo)
    return [ordered[i] for i in best[1]]


def axes_for_bar(name, log, vline, values, override=None):
    ordered = ordered_ticks(line_ticks(vline, True), True)
    if override is not None:
        positions = sorted((float(p) for p in override), reverse=True)
        if len(positions) != len(values):
            raise SystemExit("recipe.y_ticks_px: length must match recipe.axis_ticks")
        points = [(float(vline.get("x", 0)), p) for p in positions]
    else:
        points = tick_positions(ordered, values, True, log, "value axis")
    p1 = [points[0][0], points[0][1], values[0]]
    p2 = [points[-1][0], points[-1][1], values[-1]]
    checks = [
        {"px": [point[0], point[1]], "value": value}
        for point, value in zip(points[1:-1], values[1:-1])
    ]
    return {
        "name": name,
        "type": "bar",
        "image": 0,
        "log": bool(log),
        "rotated": abs(float(vline.get("angle", 0))) > 0.2,
        "calibration": {"p1": p1, "p2": p2},
        "checks": checks,
    }


def axes_for_xy(name, xlog, ylog, xline, yline, xvalues, yvalues, xoverride=None, yoverride=None):
    xticks = ordered_ticks(line_ticks(xline, False), False)
    yticks = ordered_ticks(line_ticks(yline, True), True)

    if xoverride is not None:
        positions = sorted(float(p) for p in xoverride)
        if len(positions) != len(xvalues):
            raise SystemExit("recipe.x_ticks_px: length must match recipe.x_ticks")
        xpts = [(p, float(xline.get("y", 0))) for p in positions]
    else:
        xpts = tick_positions(xticks, xvalues, False, xlog, "x axis")

    if yoverride is not None:
        positions = sorted((float(p) for p in yoverride), reverse=True)
        if len(positions) != len(yvalues):
            raise SystemExit("recipe.y_ticks_px: length must match recipe.y_ticks")
        ypts = [(float(yline.get("x", 0)), p) for p in positions]
    else:
        ypts = tick_positions(yticks, yvalues, True, ylog, "y axis")

    checks = []
    for point, value in zip(xpts[1:-1], xvalues[1:-1]):
        checks.append({"px": [point[0], point[1]], "x": value})
    for point, value in zip(ypts[1:-1], yvalues[1:-1]):
        checks.append({"px": [point[0], point[1]], "y": value})

    return {
        "name": name,
        "type": "xy",
        "image": 0,
        "xLog": bool(xlog),
        "yLog": bool(ylog),
        "noRotation": not (abs(float(xline.get("angle", 0))) > 0.2 or abs(float(yline.get("angle", 0))) > 0.2),
        "calibration": {
            "x1": [xpts[0][0], xpts[0][1], xvalues[0]],
            "x2": [xpts[-1][0], xpts[-1][1], xvalues[-1]],
            "y1": [ypts[0][0], ypts[0][1], yvalues[0]],
            "y2": [ypts[-1][0], ypts[-1][1], yvalues[-1]],
        },
        "checks": checks,
    }


def frame_box(vline, xline, width: int, height: int):
    tick_len = 0.0
    for key in ("ticksLeft", "ticksRight"):
        for t in vline.get(key) or []:
            if isinstance(t, (list, tuple)) and len(t) > 2:
                tick_len = max(tick_len, float(t[2]))
    left = float(vline.get("x", 0)) + tick_len + 2.0
    right = float(xline.get("x1", width)) - 2.0
    top = float(vline.get("y0", 0)) + 2.0
    bottom = math.floor(float(xline.get("y", height))) - 2.0
    box = [
        max(0, int(math.floor(left))),
        max(0, int(math.floor(top))),
        min(width, int(math.ceil(right))),
        min(height, int(math.ceil(bottom))),
    ]
    if box[2] - box[0] < 2 or box[3] - box[1] < 2:
        raise SystemExit(f"could not find a plot box (got {box})")
    return box


def bar_runs(image_path: Path, box, series):
    """Return per-series bar runs (x span, centre, top) inside box.

    A bar's top is the mode of the bottom-connected fill height per column.
    This ignores disconnected legend swatches and text above the bars, and
    tolerates the black error bars cutting through some columns.
    """
    arr = np.asarray(Image.open(image_path).convert("RGB"), dtype=np.int32)
    x0, y0, x1, y1 = box
    sub = arr[y0:y1, x0:x1, :]
    found = {}
    for item in series:
        rgb = item["rgb"]
        distance = item["distance"]
        mask = (
            (sub[:, :, 0] - rgb[0]) ** 2
            + (sub[:, :, 1] - rgb[1]) ** 2
            + (sub[:, :, 2] - rgb[2]) ** 2
        ) <= distance * distance
        if not mask.any():
            found[item["name"]] = []
            continue
        band = mask[max(0, mask.shape[0] - 8):, :].any(axis=0)
        runs = []
        start = None
        for x, on in enumerate(band.tolist() + [False]):
            if on and start is None:
                start = x
            elif not on and start is not None:
                runs.append([start, x - 1])
                start = None
        merged = []
        for run in runs:
            if merged and run[0] - merged[-1][1] <= 4:
                merged[-1][1] = run[1]
            else:
                merged.append(run)
        bars = []
        for a, b in merged:
            width = b - a + 1
            if width < 2:
                continue
            # A bar is a wide, solid block of colour.  Error bars and caps are
            # thin (or only cover part of the width), and legends are separated
            # from the bar by a tall strip of background.  Walk up from the
            # baseline and keep the bottom-connected run of mostly-filled rows.
            coverage = mask[:, a:b + 1].sum(axis=1) / float(width)
            started = False
            low_run = 0
            top_row = None
            for row in range(mask.shape[0] - 1, -1, -1):
                if coverage[row] >= 0.6:
                    started = True
                    top_row = row
                    low_run = 0
                elif started:
                    low_run += 1
                    if low_run > 5:
                        break
            if top_row is None:
                continue
            top = y0 + top_row
            bars.append({
                "x0": x0 + a,
                "x1": x0 + b,
                "center": (x0 + a + x0 + b + 1) / 2.0,
                "top": top,
                "width": b - a + 1,
            })
        found[item["name"]] = bars
    return found


def bar_extract(case_dir: Path):
    recipe = read_json(case_dir / "recipe.json")
    chart = str(recipe.get("chart") or "").strip().lower()
    if chart != "bar":
        raise SystemExit("bar_extract called for a non-bar chart")
    image_path = case_dir / "image.png"
    if not image_path.is_file():
        raise SystemExit(f"image missing: {image_path}")
    width, height = Image.open(image_path).size
    hlines, vlines = parse_candidate_lines(case_dir / "candidates-lines.txt")
    vline, _ = pick_axis(vlines, True)
    if vline is None:
        raise SystemExit("no ticked value axis found in candidates-lines.txt; use the full spec flow")
    xline, _ = pick_x_axis_any(hlines)
    if xline is None:
        raise SystemExit("no horizontal axis found in candidates-lines.txt; use the full spec flow")

    values = numeric_values(recipe.get("axis_ticks"), "axis_ticks")
    axis_name = str(recipe.get("axis_name") or "value")
    axis = axes_for_bar(
        axis_name,
        bool(recipe.get("y_log", False)),
        vline,
        values,
        recipe.get("y_ticks_px"),
    )

    categories = recipe.get("categories")
    if not isinstance(categories, list) or not categories:
        raise SystemExit("recipe.categories: give the category labels left to right")
    labels = [str(x) for x in categories]
    recipe_series = recipe.get("series")
    if not isinstance(recipe_series, list) or not recipe_series:
        raise SystemExit("recipe.series: give at least one series")
    default_distance = float(recipe.get("distance", 15))
    series = []
    for item in recipe_series:
        if not isinstance(item, dict) or not str(item.get("name") or "").strip():
            raise SystemExit("each recipe.series entry needs name and color")
        rgb = parse_color(item.get("color"))
        if min(rgb) > 245:
            raise SystemExit(f"series {item.get('name')}: near-white bars are not supported by the auto bar flow; use the full spec flow")
        series.append({
            "name": str(item["name"]).strip(),
            "rgb": rgb,
            "color": hex_color(rgb),
            "distance": float(item.get("distance", default_distance)),
            "recipe": item,
        })

    box = list(recipe.get("box") or frame_box(vline, xline, width, height))
    if len(box) != 4:
        raise SystemExit("recipe.box must be [x0,y0,x1,y1]")
    box = [int(round(float(v))) for v in box]
    box[0] = max(0, box[0]); box[1] = max(0, box[1])
    box[2] = min(width, box[2]); box[3] = min(height, box[3])

    runs_by_series = bar_runs(image_path, box, series)
    for item in series:
        bars = runs_by_series.get(item["name"], [])
        if len(bars) != len(labels):
            raise SystemExit(
                f"series {item['name']}: found {len(bars)} bars near the baseline, "
                f"but categories has {len(labels)}; check colour/distance/chart type"
            )
    all_centers = sorted({round(b["center"], 2) for bars in runs_by_series.values() for b in bars})
    all_widths = [b["width"] for bars in runs_by_series.values() for b in bars]
    min_width = min(all_widths) if all_widths else 0

    # Put the top of the box just above the tallest bar.  This keeps legend
    # swatches and significance text above the bars out of the search area.
    if recipe.get("box"):
        final_box = box
    else:
        min_top = min(b["top"] for bars in runs_by_series.values() for b in bars)
        final_box = [box[0], max(box[1], int(math.floor(min_top - 10))), box[2], box[3]]

    base_excludes = list(recipe.get("exclude") or [])
    datasets = []
    for item in series:
        neutral = max(item["rgb"]) - min(item["rgb"]) <= 25
        requested = item["recipe"].get("bar_strip_width")
        if requested is not None:
            strip_width = float(requested)
        else:
            strip_width = 20.0 if neutral else 8.0
        if min_width > 0:
            strip_width = min(strip_width, max(4.0, float(min_width) - 2.0))
        auto_excludes = [
            [c - strip_width / 2.0, final_box[1], c + strip_width / 2.0, final_box[3]]
            for c in all_centers
        ]
        excludes = base_excludes + list(item["recipe"].get("exclude") or []) + auto_excludes
        extract = {
            "algorithm": "bars",
            "color": item["color"],
            "distance": item["distance"],
            "box": final_box,
            "labels": labels,
            "params": item["recipe"].get("params", {"delX": 30, "delVal": 10}),
            "exclude": excludes,
        }
        ds = {
            "name": item["name"],
            "axes": axis_name,
            "color": item["color"],
            "extract": extract,
            "sort": item["recipe"].get("sort", "px"),
        }
        if item["recipe"].get("points") is not None:
            ds["points"] = item["recipe"]["points"]
        error_bars = series_error_bars(recipe, item["recipe"], "bar", f"series {item['name']}")
        if error_bars:
            ds["errorBars"] = error_bars
        datasets.append(ds)
    spec = {"name": sanitize_name(recipe.get("name") or case_dir.name), "images": ["image.png"], "axes": [axis], "datasets": datasets}
    return spec


def xy_extract(case_dir: Path):
    recipe = read_json(case_dir / "recipe.json")
    image_path = case_dir / "image.png"
    if not image_path.is_file():
        raise SystemExit(f"image missing: {image_path}")
    width, height = Image.open(image_path).size
    hlines, vlines = parse_candidate_lines(case_dir / "candidates-lines.txt")
    xline, _ = pick_axis(hlines, False)
    yline, _ = pick_axis(vlines, True)
    if xline is None or yline is None:
        raise SystemExit("could not find both ticked axes in candidates-lines.txt; use the full spec flow")
    xvalues = numeric_values(recipe.get("x_ticks"), "x_ticks")
    yvalues = numeric_values(recipe.get("y_ticks"), "y_ticks")
    axis_name = str(recipe.get("axis_name") or "value")
    axis = axes_for_xy(
        axis_name,
        bool(recipe.get("x_log", False)),
        bool(recipe.get("y_log", False)),
        xline,
        yline,
        xvalues,
        yvalues,
        recipe.get("x_ticks_px"),
        recipe.get("y_ticks_px"),
    )
    box = list(recipe.get("box") or frame_box(yline, xline, width, height))
    if len(box) != 4:
        raise SystemExit("recipe.box must be [x0,y0,x1,y1]")
    box = [int(round(float(v))) for v in box]
    box[0] = max(0, box[0]); box[1] = max(0, box[1])
    box[2] = min(width, box[2]); box[3] = min(height, box[3])
    recipe_series = recipe.get("series")
    if not isinstance(recipe_series, list) or not recipe_series:
        raise SystemExit("recipe.series: give at least one series")
    default_distance = float(recipe.get("distance", 60))
    datasets = []
    for item in recipe_series:
        if not isinstance(item, dict) or not str(item.get("name") or "").strip():
            raise SystemExit("each recipe.series entry needs name and color")
        rgb = parse_color(item.get("color"))
        algorithm = item.get("algorithm")
        if not algorithm:
            raise SystemExit(f"series {item['name']}: recipe.series[].algorithm is required for XY charts")
        extract = {
            "algorithm": str(algorithm),
            "color": hex_color(rgb),
            "distance": float(item.get("distance", default_distance)),
        }
        if item.get("box") is not None:
            extract["box"] = item["box"]
        elif item.get("include") is None:
            extract["box"] = box
        if item.get("exclude") is not None:
            extract["exclude"] = item["exclude"]
        if recipe.get("exclude"):
            extract["exclude"] = list(recipe["exclude"]) + list(extract.get("exclude") or [])
        for key in ("include", "circles", "params", "xvals", "labels"):
            if item.get(key) is not None:
                extract[key] = item[key]
        ds = {
            "name": str(item["name"]).strip(),
            "axes": axis_name,
            "color": hex_color(rgb),
            "extract": extract,
            "sort": item.get("sort", "x"),
        }
        if item.get("points") is not None:
            ds["points"] = item["points"]
        error_bars = series_error_bars(recipe, item, "xy", f"series {item['name']}")
        if error_bars:
            ds["errorBars"] = error_bars
        datasets.append(ds)
    spec = {"name": sanitize_name(recipe.get("name") or case_dir.name), "images": ["image.png"], "axes": [axis], "datasets": datasets}
    return spec


def cmd_prep(args):
    fp = load_packet_module()
    explicit_out = Path(args.out).expanduser().resolve() if args.out else None

    if args.image:
        image_path = Path(args.image).expanduser().resolve()
        if image_path.is_file():
            export_dir = image_path.parent
            records = [(image_path, {})]
        elif image_path.is_dir():
            export_dir = image_path
            records = select_export_images(export_dir, args.tag)
        else:
            raise SystemExit(f"image file or exported folder not found: {image_path}")
    else:
        item_key = str(args.item_key).strip()
        zotero_out = Path(args.zotero_out).expanduser().resolve() if args.zotero_out else ROOT / "zotero-figures" / item_key
        cmd = [sys.executable, str(TOOLS / "zotero-export.py"), "--item-key", item_key, "--out", str(zotero_out), "--scale", str(args.scale)]
        run_cmd(cmd, cwd=ROOT)
        export_dir = zotero_out
        records = select_export_images(export_dir, args.tag)

    sources = [path for path, _entry in records]
    if len(sources) > 1 and args.name:
        raise SystemExit("--name applies to one image; use --tag to select a single figure")
    if explicit_out is not None and len(sources) == 1:
        case_dirs = [explicit_out]
    else:
        flow_root = explicit_out if explicit_out is not None else export_dir / "digitized"
        case_dirs = [flow_root / source.stem for source in sources]
    folded = [case_dir.name.casefold() for case_dir in case_dirs]
    if len(set(folded)) != len(folded):
        raise SystemExit("two selected images map to the same output folder; rename one image or use --tag")
    for case_dir in case_dirs:
        if (case_dir / "recipe.json").exists() and not args.force:
            raise SystemExit(
                f"recipe.json already exists in {case_dir}; use a new location or --force to regenerate"
            )

    used_names = set()
    for source, case_dir in zip(sources, case_dirs):
        meta = fp.read_manifest_metadata(source) if source.parent.is_dir() else {}
        if args.name:
            recipe_name = args.name
        elif explicit_out is not None and len(sources) == 1:
            recipe_name = case_dir.name
        else:
            recipe_name = unique_name(default_recipe_name(source, meta), used_names)

        case_dir.mkdir(parents=True, exist_ok=True)
        image_out = case_dir / "image.png"
        if source.resolve() != image_out.resolve():
            with Image.open(source) as im:
                if (source.suffix.lower() == ".png") and im.format == "PNG":
                    shutil.copy2(source, image_out)
                else:
                    im.convert("RGB").save(image_out)
        with Image.open(image_out) as im:
            width, height = im.size

        lines_path = case_dir / "candidates-lines.txt"
        colors_path = case_dir / "candidates-colors.json"
        line_rc, line_err = fp.run_wpd_lines(image_out, lines_path)
        color_rc, color_err = fp.run_wpd_colors(image_out, colors_path)

        item = meta.get("item", {})
        annotation = meta.get("annotation", {})
        packet = {
            "case": case_dir.name,
            "source": {
                "image": str(source),
                "item_key": item.get("key") or export_dir.name,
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
            "image": {"file": "image.png", "width": width, "height": height},
            "candidates": {
                "lines_file": lines_path.name,
                "colors_file": colors_path.name,
                "lines_exit": line_rc,
                "colors_exit": color_rc,
                "lines_stderr": (line_err or "")[:2000],
                "colors_stderr": (color_err or "")[:2000],
            },
        }
        write_json(case_dir / "packet.json", packet)

        hints = {"y_ticks_px": [], "x_ticks_px": [], "colors": []}
        hlines, vlines = parse_candidate_lines(lines_path)
        vline, vticks = pick_axis(vlines, True)
        if vline is not None:
            hints["y_ticks_px"] = [round(t[1], 2) for t in ordered_ticks(vticks, True)]
        xline, xticks = pick_axis(hlines, False)
        if xline is not None:
            hints["x_ticks_px"] = [round(t[0], 2) for t in ordered_ticks(xticks, False)]
        if colors_path.is_file():
            try:
                colors = read_json(colors_path).get("colors", [])
                hints["colors"] = [c.get("hex") for c in colors[:8] if c.get("hex")]
            except Exception:
                pass

        recipe = {
            "_hint": (
                "Fill chart (bar|xy). bar: axis_ticks (bottom->top), categories, "
                "series=[{name,color}]. xy: x_ticks (left->right), y_ticks (bottom->top), "
                "series=[{name,color,algorithm,params?}]. Optional: y_log/x_log, distance, "
                "exclude, box, error_bars (e.g. {\"y\":{\"color\":\"#000000\",\"distance\":210,"
                "\"directions\":\"auto\"}}; 'auto' reads the visible upper/lower whiskers). "
                "Keep hints; run finish after editing."
            ),
            "name": recipe_name,
            "chart": "",
            "axis_ticks": [],
            "categories": [],
            "series": [],
            "x_ticks": [],
            "y_ticks": [],
            "x_log": False,
            "y_log": False,
            "error_bars": {},
            "hints": hints,
        }
        write_json(case_dir / "recipe.json", recipe)
        print(f"prepared {case_dir.name}: {width}x{height}")
        print(f"image : {image_out}")
        print(f"recipe: {case_dir / 'recipe.json'}")
        print(f"hints : {len(hints['y_ticks_px'])} y-ticks, {len(hints['x_ticks_px'])} x-ticks, {len(hints['colors'])} colors")
        if line_rc or color_rc:
            print(f"WARN  : candidate commands exited lines={line_rc}, colors={color_rc}")
        print(f"next  : edit recipe.json, then run: uv run python tools/dshplot-flow.py finish \"{case_dir}\"")


def cmd_finish(args):
    case_dir = Path(args.case).expanduser().resolve()
    spec_path = case_dir / "spec.json"
    if args.from_spec:
        if not spec_path.is_file():
            raise SystemExit(f"spec missing: {spec_path}")
        spec = read_json(spec_path)
    else:
        recipe_path = case_dir / "recipe.json"
        if not recipe_path.is_file():
            raise SystemExit(f"recipe missing: {recipe_path}")
        recipe = read_json(recipe_path)
        chart = str(recipe.get("chart") or "").strip().lower()
        if chart not in ("bar", "xy"):
            raise SystemExit("recipe.chart must be 'bar' or 'xy'")
        if chart == "bar":
            spec = bar_extract(case_dir)
        else:
            spec = xy_extract(case_dir)
        write_json(spec_path, spec)

    projects_dir = Path(args.projects_dir).expanduser().resolve()
    projects_dir.mkdir(parents=True, exist_ok=True)
    relpath = (
        normalize_project_relpath(args.project_relpath)
        if getattr(args, "project_relpath", None)
        else default_project_relpath(case_dir, spec["name"])
    )
    project_path = resolve_project_target(projects_dir, relpath)
    if project_path.exists() and not args.overwrite:
        raise SystemExit(
            f"project already exists: {project_path}; pass --overwrite to replace it"
        )

    # Use a disposable system temp folder for the headless browser profile.
    # Nothing from it belongs in the figure folder; clean old .wpd-tmp too.
    shutil.rmtree(case_dir / ".wpd-tmp", ignore_errors=True)
    with tempfile.TemporaryDirectory(prefix="dshplot-wpd-") as wpd_tmp:
        tmp_projects = Path(wpd_tmp) / "projects"
        cmd = [
            NODE,
            str(WPD_ROOT / "scripts" / "digitize" / "cli.js"),
            "run",
            str(spec_path),
            "--project",
            "--projects-dir",
            str(tmp_projects),
        ]
        export = str(args.export or "").strip()
        if export and export.lower() not in ("none", "no", "0"):
            cmd += ["--export", export]
        if args.overwrite:
            cmd.append("--overwrite")
        proc = run_cmd(
            cmd,
            cwd=WPD_ROOT,
            check=False,
            env=env_with_temp(wpd_tmp),
        )
        if proc.returncode == 0:
            produced = tmp_projects / f"{spec['name']}.tar.gz"
            if not produced.is_file():
                candidates = sorted(tmp_projects.glob("*.tar.gz"))
                if len(candidates) == 1:
                    produced = candidates[0]
            if not produced.is_file():
                raise SystemExit(f"WPD did not write the expected project under {tmp_projects}")
            project_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_target = project_path.with_name(
                f".{project_path.name}.{os.getpid()}.tmp"
            )
            try:
                shutil.copy2(produced, tmp_target)
                os.replace(tmp_target, project_path)
            finally:
                if tmp_target.exists():
                    tmp_target.unlink()
    if proc.returncode != 0:
        tail = "\n".join((proc.stderr or proc.stdout or "").strip().splitlines()[-12:])
        raise SystemExit(f"WPD run failed ({proc.returncode}):\n{tail}")

    validate = [
        sys.executable,
        str(TOOLS / "validate-digitization.py"),
        str(spec_path),
        "--max-axis-error",
        str(args.max_axis_error),
    ]
    run_cmd(validate, cwd=ROOT, check=False)
    checks_path = case_dir / "checks.json"
    if not checks_path.is_file():
        raise SystemExit("validation did not write checks.json")
    checks = read_json(checks_path)
    status = str(checks.get("status", "fail")).upper()
    axes = ", ".join(
        f"{a.get('name')}={a.get('worstCheckErrorPercent')}%" for a in checks.get("axes", [])
    )
    datasets = ", ".join(
        f"{d.get('name')}={d.get('actualCount')}" for d in checks.get("datasets", [])
    )
    overlay = next(iter(sorted(case_dir.glob("overlay-*.png"))), None)
    rel = lambda p: str(Path(p).resolve().relative_to(ROOT)) if p and Path(p).resolve().is_relative_to(ROOT) else str(p)
    print(f"{status} {spec['name']} | axis {axes} | points {datasets}")
    print(f"project: {rel(project_path)}")
    csv = case_dir / f"{spec['name']}.csv"
    if csv.is_file():
        print(f"csv    : {rel(csv)}")
    if overlay:
        print(f"overlay: {rel(overlay)}")
    for message in checks.get("errors", []):
        print(f"ERROR: {message}")
    for message in checks.get("warnings", []):
        print(f"WARN : {message}")
    if status == "FAIL":
        raise SystemExit(1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)

    prep = sub.add_parser("prep", help="export or copy an image, make candidates and recipe.json")
    prep.add_argument(
        "--out",
        help=(
            "case directory for one image, or parent directory for several; "
            "default: <export dir>/digitized/<figure stem>"
        ),
    )
    source = prep.add_mutually_exclusive_group(required=True)
    source.add_argument(
        "--image",
        help=(
            "already exported image file or folder, e.g. "
            "zotero-figures/00_Inbox/<item-key>; a folder prepares all its images unless --tag picks one"
        ),
    )
    source.add_argument("--item-key", help="Zotero parent item key")
    prep.add_argument("--tag", help="annotation tag/file stem to pick one image, e.g. 图5")
    prep.add_argument("--name", help="project/spec name for one image (default: derived from export metadata)")
    prep.add_argument("--scale", type=float, default=4.0, help="Zotero render scale when exporting")
    prep.add_argument("--zotero-out", help="directory for the Zotero export (default: zotero-figures/<item-key>)")
    prep.add_argument("--force", action="store_true", help="overwrite an existing recipe.json")
    prep.set_defaults(func=cmd_prep)

    finish = sub.add_parser(
        "finish",
        help="recipe or existing spec -> WPD -> CSV/project -> validation",
    )
    finish.add_argument("case", help="case directory made by prep")
    finish.add_argument(
        "--from-spec",
        action="store_true",
        help="use an existing spec.json instead of recipe.json (complete workflow)",
    )
    finish.add_argument("--projects-dir", default=str(PROJECTS), help="WPD projects directory")
    finish.add_argument(
        "--project-relpath",
        "--project-path",
        dest="project_relpath",
        help=(
            "project path relative to projects dir, e.g. 00_Inbox/VADBP69S/图5 or "
            "00_Inbox/VADBP69S/图5.tar.gz; default mirrors the image's folder under "
            "zotero-figures (without 'digitized')"
        ),
    )
    finish.add_argument("--export", default="csv", help="WPD exports (default: csv; use none to skip)")
    finish.add_argument("--overwrite", action="store_true", help="replace an existing project")
    finish.add_argument("--max-axis-error", type=float, default=0.3, help="validation limit in percent (default 0.3)")
    finish.set_defaults(func=cmd_finish)

    args = ap.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
