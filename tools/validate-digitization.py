#!/usr/bin/env python3
"""Validate WPD digitization specs and their results.json files.

This is the automatic-check part of the half-script/half-AI workflow. It
checks calibration errors, expected point counts, empty/missing datasets,
missing values, and file presence. Only figures that fail these checks need
an AI or human review.
"""
import argparse
import json
import math
import re
import sys
from pathlib import Path

DEFAULT_MAX_AXIS_ERROR = 0.3  # percent of axis


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def expected_count(dataset_spec):
    if isinstance(dataset_spec.get("points"), list):
        return len(dataset_spec["points"])
    extract = dataset_spec.get("extract") or {}
    if isinstance(extract.get("labels"), list):
        return len(extract["labels"])
    if isinstance(extract.get("xvals"), list):
        return len(extract["xvals"])
    return None


def is_missing(value):
    if value is None or value == "":
        return True
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return True
    return False


def error_axes_of(dataset_spec):
    """Return {axis: config} for a dataset's errorBars, or {}."""
    raw = dataset_spec.get("errorBars")
    if not raw:
        return {}
    axes = {}
    if raw is True:
        return {"y": {}}
    if isinstance(raw, str):
        for part in re.split(r"[\s,+]+", raw.strip()):
            key = part.lower()
            if key in ("both", "xy"):
                axes.update({"x": {}, "y": {}})
            elif key in ("x", "y"):
                axes[key] = {}
        return axes
    if isinstance(raw, (list, tuple)):
        for part in raw:
            key = str(part).lower()
            if key in ("x", "y"):
                axes[key] = {}
        return axes
    if isinstance(raw, dict):
        for axis, val in raw.items():
            if axis not in ("x", "y") or val is None or val is False:
                continue
            axes[axis] = val if isinstance(val, dict) else {}
    return axes


def check_spec(spec_path, max_axis_error):
    spec_path = spec_path.resolve()
    figure_dir = spec_path.parent
    errors = []
    warnings = []
    axes_report = []
    datasets_report = []

    try:
        spec = load_json(spec_path)
    except Exception as exc:
        return {
            "spec": str(spec_path),
            "name": None,
            "status": "fail",
            "errors": [f"cannot read spec: {exc}"],
            "warnings": [],
            "axes": [],
            "datasets": [],
            "needsAiReview": True,
        }

    name = spec.get("name") or spec_path.parent.name

    for image in spec.get("images", []):
        image_path = Path(image)
        if not image_path.is_absolute():
            image_path = figure_dir / image_path
        if not image_path.is_file():
            errors.append(f"image missing: {image}")

    results_path = figure_dir / "results.json"
    results = None
    if not results_path.is_file():
        errors.append("results.json missing")
    else:
        try:
            results = load_json(results_path)
        except Exception as exc:
            errors.append(f"cannot read results.json: {exc}")

    if not list(figure_dir.glob("overlay-*.png")):
        warnings.append("overlay-*.png missing (human visual check unavailable)")

    results_axes = {}
    results_datasets = {}
    if results is not None:
        results_axes = {
            a.get("name"): a for a in results.get("axes", []) if isinstance(a, dict)
        }
        results_datasets = {
            d.get("name"): d for d in results.get("datasets", []) if isinstance(d, dict)
        }

    spec_axes = spec.get("axes", [])
    if not spec_axes:
        errors.append("spec has no axes")
    spec_axis_names = [a.get("name") for a in spec_axes]
    if len(spec_axis_names) != len(set(spec_axis_names)):
        errors.append("duplicate axis names in spec")

    for axis in spec_axes:
        axis_name = axis.get("name")
        result_axis = results_axes.get(axis_name)
        row = {
            "name": axis_name,
            "type": axis.get("type", "xy"),
            "worstCheckErrorPercent": None,
            "status": "pass",
        }
        checks = axis.get("checks") or []
        if not checks:
            warnings.append(f"axis {axis_name}: no calibration check points")

        if results is None:
            row["status"] = "fail"
            axes_report.append(row)
            continue
        if result_axis is None:
            errors.append(f"axis missing in results: {axis_name}")
            row["status"] = "fail"
            axes_report.append(row)
            continue

        worst = result_axis.get("worstCheckErrorPercent")
        if worst is None:
            warnings.append(f"axis {axis_name}: worst check error not available")
        else:
            row["worstCheckErrorPercent"] = worst
            try:
                if float(worst) > max_axis_error:
                    errors.append(
                        f"axis {axis_name}: worst calibration error "
                        f"{worst:.3f}% > {max_axis_error:.3f}%"
                    )
                    row["status"] = "fail"
            except (TypeError, ValueError):
                errors.append(f"axis {axis_name}: invalid worst check error {worst!r}")
                row["status"] = "fail"
        axes_report.append(row)

    known_axis_names = {a.get("name") for a in spec_axes}
    for axis_name in results_axes:
        if axis_name and axis_name not in known_axis_names:
            warnings.append(f"axis in results but not in spec: {axis_name}")

    raw_datasets = spec.get("datasets", [])
    spec_dataset_names = [d.get("name") for d in raw_datasets]
    if len(spec_dataset_names) != len(set(spec_dataset_names)):
        errors.append("duplicate dataset names in spec")
    spec_datasets = {d.get("name"): d for d in raw_datasets}
    if not spec_datasets:
        errors.append("spec has no datasets")

    for dataset_name in spec_datasets:
        if dataset_name not in results_datasets:
            errors.append(f"dataset missing in results: {dataset_name}")

    for dataset_name, result_entry in results_datasets.items():
        if dataset_name not in spec_datasets and not (
            isinstance(result_entry, dict) and result_entry.get("generated")
        ):
            warnings.append(f"dataset in results but not in spec: {dataset_name}")

    for dataset_name, dataset_spec in spec_datasets.items():
        result_ds = results_datasets.get(dataset_name)
        row = {
            "name": dataset_name,
            "expectedCount": expected_count(dataset_spec),
            "actualCount": None,
            "status": "pass",
        }
        if results is None:
            row["status"] = "fail"
            datasets_report.append(row)
            continue
        if result_ds is None:
            row["status"] = "fail"
            datasets_report.append(row)
            continue

        rows = result_ds.get("rows", [])
        fields = result_ds.get("fields", [])
        actual = result_ds.get("count", len(rows))
        row["actualCount"] = actual

        expected = row["expectedCount"]
        if actual == 0:
            errors.append(f"dataset {dataset_name}: no points")
            row["status"] = "fail"
        if expected is not None and actual != expected:
            errors.append(
                f"dataset {dataset_name}: got {actual} points, expected {expected}"
            )
            row["status"] = "fail"

        if "Label" in fields:
            label_idx = fields.index("Label")
            labels = []
            for result_row in rows:
                if label_idx < len(result_row):
                    labels.append(result_row[label_idx])
            if len(labels) != len(set(labels)):
                warnings.append(f"dataset {dataset_name}: duplicate labels")

        for row_index, result_row in enumerate(rows):
            if len(fields) and len(result_row) != len(fields):
                errors.append(
                    f"dataset {dataset_name}: row {row_index} has "
                    f"{len(result_row)} values, expected {len(fields)}"
                )
                row["status"] = "fail"
                continue
            for value_index, value in enumerate(result_row):
                if is_missing(value):
                    field_name = fields[value_index] if value_index < len(fields) else value_index
                    errors.append(
                        f"dataset {dataset_name}: missing value at row {row_index}, "
                        f"column {field_name}"
                    )
                    row["status"] = "fail"

        # ------------------------------------------------------ error bars
        expected_errors = error_axes_of(dataset_spec)
        if expected_errors:
            before_errors = len(errors)
            error_report = {}
            base_row_count = len(rows)
            for axis in ("x", "y"):
                if axis not in expected_errors:
                    continue
                axis_errors_before = len(errors)
                axis_warnings_before = len(warnings)
                cfg = expected_errors[axis] if isinstance(expected_errors[axis], dict) else {}
                requested = str(cfg.get("directions", "auto")).strip().lower()
                requested = {"plus": "upper", "minus": "lower"}.get(requested, requested)
                if requested not in ("auto", "both", "upper", "lower"):
                    requested = "auto"
                optional = bool(cfg.get("optional", False))
                if requested == "upper":
                    sides = ["upper"]
                elif requested == "lower":
                    sides = ["lower"]
                else:
                    sides = ["upper", "lower"]
                result_error_info = (result_ds.get("errorBars") or {}).get("axes", {}).get(axis, {})
                ds_names = result_error_info.get("datasets", {}) if isinstance(result_error_info, dict) else {}
                if not isinstance(ds_names, dict):
                    ds_names = {}
                side_sources = {}
                missing = {}
                dataset_names = {}
                for side in sides:
                    derived_name = ds_names.get(side)
                    dataset_names[side] = derived_name
                    derived = results_datasets.get(derived_name) if derived_name else None
                    source_rows = []
                    valid = False
                    if derived is not None:
                        generated = derived.get("generated") or {}
                        if (
                            generated.get("from") == dataset_name
                            and generated.get("axis") == axis
                            and generated.get("side") == side
                        ):
                            valid = True
                        else:
                            errors.append(
                                f"dataset {dataset_name}: generated {axis} {side} dataset "
                                f"{derived_name!r} has wrong 'generated' metadata"
                            )
                        dfields = derived.get("fields", [])
                        drows = derived.get("rows", [])
                        source_rows = derived.get("sourceRows")
                        if not isinstance(source_rows, list) or len(source_rows) != len(drows):
                            errors.append(
                                f"generated dataset {derived_name}: sourceRows missing or does not match rows"
                            )
                            source_rows = list(range(len(drows)))
                        if derived.get("count", len(drows)) != len(drows):
                            errors.append(
                                f"generated dataset {derived_name}: count does not match rows"
                            )
                        good_rows = []
                        for ri, source_row in enumerate(source_rows):
                            if (
                                not isinstance(source_row, int)
                                or source_row < 0
                                or source_row >= base_row_count
                            ):
                                errors.append(
                                    f"generated dataset {derived_name}: invalid sourceRows entry {source_row!r}"
                                )
                            else:
                                good_rows.append(source_row)
                        if len(set(good_rows)) != len(good_rows):
                            errors.append(f"generated dataset {derived_name}: duplicate sourceRows")
                        for ri, drow in enumerate(drows):
                            if len(dfields) and len(drow) != len(dfields):
                                errors.append(
                                    f"generated dataset {derived_name}: row {ri} has "
                                    f"{len(drow)} values, expected {len(dfields)}"
                                )
                                continue
                            for vi, value in enumerate(drow):
                                fname = dfields[vi] if vi < len(dfields) else vi
                                if fname == "Label":
                                    continue
                                if is_missing(value):
                                    errors.append(
                                        f"generated dataset {derived_name}: missing value at row {ri}, column {fname}"
                                    )
                        source_rows = good_rows if valid else []
                    side_sources[side] = set(source_rows) if valid else None
                    missing[side] = [
                        ri for ri in range(base_row_count)
                        if ri not in (set(source_rows) if valid else set())
                    ]
                present = [s for s in sides if side_sources.get(s) is not None]
                covered = set()
                for side in present:
                    covered.update(side_sources[side] or set())
                missing_all = [ri for ri in range(base_row_count) if ri not in covered]

                def report(message):
                    if optional:
                        warnings.append(message)
                    else:
                        errors.append(message)

                if requested == "auto":
                    if not present:
                        report(
                            f"dataset {dataset_name}: {axis} error bars requested but results "
                            "have no generated upper/lower datasets"
                        )
                    elif missing_all:
                        labels = []
                        for ri in missing_all[:12]:
                            if "Label" in fields and fields.index("Label") < len(rows[ri]):
                                labels.append(str(rows[ri][fields.index("Label")]))
                            else:
                                labels.append(str(ri))
                        report(
                            f"dataset {dataset_name}: no {axis} error bar found at "
                            f"{len(missing_all)} row(s): {', '.join(labels)}"
                        )
                    for side in present:
                        if missing.get(side) and len(missing[side]) < base_row_count:
                            warnings.append(
                                f"dataset {dataset_name}: {axis} {side} error not detected at "
                                f"{len(missing[side])} row(s): {missing[side][:12]} "
                                f"(auto accepts one-sided bars; point omitted from "
                                f"{dataset_names.get(side)})"
                            )
                else:
                    required_sides = sides
                    for side in required_sides:
                        if side_sources.get(side) is None or missing.get(side):
                            bad = missing.get(side) or []
                            report(
                                f"dataset {dataset_name}: {axis} {side} error missing or invalid "
                                f"for {len(bad)} row(s): {bad[:12]}"
                            )
                error_report[axis] = {
                    "requested": requested,
                    "optional": optional,
                    "datasets": {s: dataset_names.get(s) for s in present},
                    "missing": missing,
                    "missingAll": missing_all,
                    "status": "fail" if len(errors) > axis_errors_before else (
                        "warn" if len(warnings) > axis_warnings_before else "pass"
                    ),
                }
            row["errorBars"] = error_report
            if len(errors) > before_errors:
                row["status"] = "fail"
            elif row.get("status") == "pass" and any(
                w for w in warnings if f"dataset {dataset_name}:" in w
            ):
                row["status"] = "warn"
        datasets_report.append(row)

    status = "fail" if errors else ("warn" if warnings else "pass")
    return {
        "spec": str(spec_path),
        "name": name,
        "status": status,
        "maxAxisErrorPercent": max_axis_error,
        "errors": errors,
        "warnings": warnings,
        "axes": axes_report,
        "datasets": datasets_report,
        "needsAiReview": bool(errors),
    }


def collect_specs(paths):
    specs = []
    for raw in paths:
        path = Path(raw).expanduser().resolve()
        if path.is_dir():
            specs.extend(sorted(path.rglob("spec.json")))
        elif path.is_file():
            specs.append(path)
        else:
            raise SystemExit(f"path not found: {raw}")
    return specs


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("paths", nargs="+", help="spec.json files or directories to scan")
    ap.add_argument(
        "--max-axis-error",
        type=float,
        default=DEFAULT_MAX_AXIS_ERROR,
        help="maximum allowed worst calibration check error, in percent (default 0.3)",
    )
    args = ap.parse_args()

    specs = collect_specs(args.paths)
    if not specs:
        raise SystemExit("no spec.json files found")

    reports = []
    for spec_path in specs:
        report = check_spec(spec_path, args.max_axis_error)
        reports.append(report)
        checks_path = spec_path.parent / "checks.json"
        checks_path.write_text(
            json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        print(
            f"{report['status'].upper():4}  {report['name']}  "
            f"-> {checks_path}"
        )
        for message in report["errors"]:
            print(f"      ERROR: {message}")
        for message in report["warnings"]:
            print(f"      WARN:  {message}")

    failed = sum(1 for r in reports if r["status"] == "fail")
    warned = sum(1 for r in reports if r["status"] == "warn")
    passed = sum(1 for r in reports if r["status"] == "pass")
    print(f"summary: {len(reports)} figure(s): pass={passed}, warn={warned}, fail={failed}")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
