# digitize: tool and spec reference

## The tool

`node scripts/digitize/cli.js <command>` runs WPD's own source code in headless Chromium. It needs
`npm install`, but not `npm run build`. Every box is `x0,y0,x1,y1` in image pixels.

| Command | What it does |
| --- | --- |
| `prepare <paths...> --out <dir> [--scale 3] [--pages 1,3-5]` | Images/PDFs/folders → PNGs in `<dir>/images`, listed in `<dir>/manifest.json` |
| `crop <image> --box B --out <png> [--scale 1]` | Cut a figure out of a page |
| `grid <image> --out <png> [--box B] [--step px] [--zoom z]` | The image or a zoomed part with a labelled pixel grid; unsmoothed pixels when zoomed |
| `lines <image> [--box B] [--min-length 0.2]` | Straight lines within ±3° of horizontal/vertical, as below |
| `colors <image> [--box B] [--top 12]` | Colors in the box, most common first (background left out); `gray: true` for black/gray |
| `run <spec.json> [--project] [--projects-dir D] [--export csv,xlsx,mat,python,json] [--overwrite] [--out D] [--hide-masks]` | Calibrate and extract per the spec; writes `results.json`, `overlay-<image>.png`, and optionally the project and exports |

What `lines` reports for each line:

- its centre: `y` or `x`, plus the positions at both ends
- its extent and `angle` (degrees)
- `thickness` and `style`: `dark` for axes and frames, `faint` for grid lines
- for dark lines, the tick marks on each side as `[x, y, length]` (length in px). These can
  include label glyphs and data lines touching the line; keep the evenly spaced ones.

`min-length` is a fraction of the box size. Lower it, or give a `--box`, for small panels.

Pixel coordinates follow WPD: `(x + 0.5, y + 0.5)` is the centre of pixel `(x, y)`.

## Spec

```json
{
  "name": "smith2021_fig3",
  "images": ["../images/smith2021_p4_fig3.png"],
  "axes": [ ... ],
  "datasets": [ ... ]
}
```

- `name`: the project file name, so `projects/<name>.tar.gz`. Letters, digits, space and `_ . + ( ) -`.
- `images`: PNG paths, relative to the spec. One project can hold several images; each axes
  says which one with `"image": <index>` (default 0).
- Axes names and dataset names must be unique within the project.

### Axes

XY (the default type). Each calibration point is `[px, py, value]`. Values may be numbers or
date strings such as `"2024/01/15"`.

```json
{
  "name": "Fig 3a", "type": "xy", "image": 0,
  "xLog": false, "yLog": true,
  "noRotation": true,
  "calibration": {"x1": [110.5, 540.5, 0], "x2": [860.5, 540.5, 10],
                  "y1": [110.5, 540.5, 0.001], "y2": [110.5, 60.5, 1]},
  "checks": [{"px": [298.5, 540.5], "x": 2.5}, {"px": [110.5, 220.5], "y": 0.1}]
}
```

`noRotation` (default `true`) assumes the axes are aligned with the image. Set it to `false`
for tilted scans; the X points then need to lie on the X axis and the Y points on the Y axis.

Bar charts are calibrated on the value axis only:

```json
{"name": "Revenue", "type": "bar", "log": false, "rotated": false,
 "calibration": {"p1": [90.5, 480.5, 0], "p2": [90.5, 60.5, 80]},
 "checks": [{"px": [90.5, 270.5], "value": 40}]}
```

Polar charts: P1 and P2 are `[px, py, r, theta]` and must be at different radii.

```json
{"name": "Pattern", "type": "polar", "degrees": true, "clockwise": false, "rLog": false,
 "calibration": {"origin": [400, 430], "p1": [464, 430, 0.2, 0], "p2": [400, 110, 1.0, 90]},
 "checks": [{"px": [720, 430], "r": 1.0, "theta": 0}]}
```

`"type": "image"` gives plain pixel coordinates and needs no calibration.

### Datasets

```json
{
  "name": "Series A", "axes": "Fig 3a", "color": "#1f77b4",
  "extract": {
    "algorithm": "averaging-window",
    "color": "#1f77b4", "distance": 60,
    "box": [113, 63, 858, 538],
    "include": [[...], [...]],
    "exclude": [[130, 75, 250, 128]],
    "circles": [[cx, cy, r]],
    "params": {"xStep": 5, "yStep": 5}
  },
  "points": [{"px": [127, 567.3]}, {"data": [2.5, 0.31]}, {"px": [300, 200], "label": "Jan"}],
  "sort": "x"
}
```

- `color`: the dataset color shown in WPD (defaults to the extraction color).
- `extract`: one automatic extraction per dataset. It is saved in the project, so the user can
  rerun it in WPD.
  - `box` or `include`: the areas to search. `exclude`: areas left out. `circles` (optional):
    also keep only pixels inside these circles, useful for polar plots.
  - An area in `include`/`exclude` can be a box `[x0, y0, x1, y1]`, a polygon
    `{"polygon": [[x, y], ...]}`, or a band `{"band": [[x, y], ...], "width": 10}` (every
    pixel within width/2 of the polyline). A band along each of two same-colored curves keeps
    them apart; exclude where they cross.
  - `color`: `[r, g, b]` or `"#rrggbb"`. `distance`: color tolerance, default 60.
- `points`: added after the extraction.
  - `px`: an image pixel.
  - `data`: data values (numbers or date text). XY axes only; the tool converts them to
    pixels.
  - `label`: the point's label (bar charts).
- `sort`: reorders the points by `"x"`, `"y"` (data), `"theta"` (polar), `"px"` or `"py"`
  (pixel). Use it when you mix extracted and manual points, or for polar curves.

### Error bars

Add `"errorBars"` to an XY or bar dataset to read straight whiskers around its extracted points.
It runs after extraction/sorting and before tables and exports are built.

```json
{
  "name": "Series A", "axes": "Fig 3a",
  "extract": {"algorithm": "blobs", "color": "#1f77b4", "distance": 50, "box": [113, 63, 858, 538]},
  "errorBars": {
    "x": {"color": "#000000", "distance": 210, "directions": "auto"},
    "y": {"color": "#000000", "distance": 210, "directions": "auto"}
  }
}
```

- Keys are `"x"` (horizontal whiskers, XY only) and `"y"` (vertical whiskers; both XY and bar).
  Shortcuts: `true` or `"y"` means y only, `"both"` or `["x","y"]` means both axes. Each axis
  value can be `true`, a colour string, or an option object.
- `directions`: `auto` (default, read whichever sides are visibly drawn), `both` (require upper
  and lower), `upper` or `lower` (only that side; `plus`/`minus` are aliases). "upper" is the
  larger data value, "lower" the smaller, independent of screen orientation.
- Options and defaults: `color` `#000000`; `distance` `210` (RGB Euclidean, same units as WPD
  extraction); `window` `5` px (perpendicular search half-width); `bridge` skips non-matching
  pixels around the point hidden by a marker (`2` for bar, `12` for XY); `gap` `1` px allowed
  inside a whisker; `minRun` `2` px; `maxLength` `300` px; `capMinWidth` `4`, `capWindow` `10`,
  `capSearch` `3` for the end caps; `minInner` `5` px (bar: minimum whisker length into the bar,
  so the bar's own top edge is not mistaken for a hidden lower whisker); `optional` `false`
  (validation only: missing sides become warnings).
- Results are ordinary WPD datasets with explicit points at the whisker endpoints, not computed
  error columns: `<name>_upper` / `<name>_lower` for y, and `<name>_x_upper` / `<name>_x_lower`
  for x. They are selected/edited/inspected in the WPD tree and data table like any other
  dataset, saved in the project, and exported to CSV/XLSX. Bar datasets keep the category
  `Label`; XY datasets have `X,Y`. The axis reading of the point is the upper/lower value (the
  larger data value is upper); no subtraction from the mean is done. Points whose side was not
  found are not added, so a partial side dataset has fewer points.
- `results.json` gets one entry per generated dataset, with `generated: {from, axis, side}` and
  `sourceRows` (the source dataset row indices). The source dataset's `errorBars` summary lists
  the generated dataset names, detected/capped counts, missing row indices, and rows with no
  bar at all. For exports, missing rows of generated datasets are padded with nulls at their
  source indices so columns stay aligned; the WPD UI's per-dataset export contains only the
  actual points. The overlay draws the generated points (one legend entry each) plus the
  detected whiskers/caps.
- Limits: straight horizontal/vertical whiskers only; stars or text touching a cap, slanted or
  curved bars, or a filled bar hiding the inward half of a whisker are not recoverable. Tune
  `color`/`distance`/`window`/`bridge` or set `directions` explicitly when needed. The tool
  reports endpoint positions, not whether the bar is SD, SE or CI.

### Algorithms and params

Params left out take WPD's defaults; for the X-step algorithms those come from the axes range.

| algorithm | params | notes |
| --- | --- | --- |
| `averaging-window` | `xStep`, `yStep` (px, default 10) | Centre of each blob of matching pixels, column by column. Works for any curve, including ones that turn back on themselves. |
| `x-step` | `xmin`, `delx`, `xmax`, `ymin`, `ymax` (data units), `lineWidth` (px) | One point every `delx` in X |
| `x-step-interp` | `xmin`, `delx`, `xmax`, `ymin`, `ymax`, `smoothing` (% of ΔX) | Interpolates between the curve's pixels. On log X axes, `delx` is a ratio. Functions only. |
| `custom-x` | `ymin`, `ymax`, `curveWidth` (px), plus `"xvals": [1, 2, 5]` in `extract` | Y at the given X values. `xvals` may be dates (`["2024/01/01", "2024/02/01"]`). The tool warns when some X values found no curve pixels, typically at the line's ends or under an axis; add those as `points`. |
| `blobs` | `minDia`, `maxDia` (px, defaults 0 / 5000) | One point per blob (its centroid), plus area and moment columns. Set the diameters to separate markers from line pieces and text. |
| `bars` | `delX` (px, default 30), `delVal` (px, default 10), plus `"labels": [...]` in `extract` | One point at the top of each bar, labelled in order along the axis. WPD labels them Bar0, Bar1... without `labels`. |

## Output

`run` prints the check errors, a summary of each dataset and any warnings, then writes:

- `results.json`, with for each dataset:
  - `fields` (column names), and `rows` (the data, as WPD exports it; dates as text)
  - `pixels`
  - `extraction`: matched pixel count, mask size and the params used
  - `generated` / `sourceRows`: marks a generated upper/lower dataset and maps its points to
    source rows
  - `errorBars`: generated dataset names, counts and missing rows on the source dataset
- `overlay-<image>.png`: the image faded, with points circled in a color per dataset (legend at
  top left), bar labels, calibration points (red crosses), error-bar whiskers/caps and the mask
  areas (blue for include, red for exclude; bands are shaded). `--hide-masks` leaves the mask
  areas out.
- with `--project`: `projects/<name>.tar.gz`, exactly as the app saves a project (images, axes,
  datasets and extraction settings)
- with `--export`: `<name>.csv` (all datasets side by side, two header rows, as WPD's "Export
  All Data"), `<name>.xlsx` (one sheet per dataset), `<name>.mat`, `<name>.py`, `<name>.json`. Dates are text in all of them, including the
  Excel cells.
