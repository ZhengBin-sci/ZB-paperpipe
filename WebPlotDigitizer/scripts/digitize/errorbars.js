/*
    Error-bar reader for the digitize tool.

    It finds straight vertical/horizontal error-bar whiskers around a point
    already extracted by WPD, in image pixel coordinates.  The caller turns the
    detected whisker ends into ordinary WPD datasets (upper/lower points), so
    they can be inspected in the WPD project.  No error magnitude is computed.

    This file has no browser dependencies: page.js loads it as a global and
    Node tests can require() it directly.
*/
(function(root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.wpdErrorBars = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
    'use strict';

    const AXES = ['x', 'y'];
    const DEFAULTS = {
        color: '#000000',
        distance: 210,
        directions: 'auto', // auto | both | upper | lower
        window: 5, // search half-width perpendicular to the whisker, px
        bridge: null, // non-matching px allowed around the point (null: 2 bar, 12 xy)
        gap: 1, // non-matching px allowed inside a whisker
        minRun: 2, // minimum matched pixels along a whisker
        maxLength: 300, // maximum search distance from the point, px
        capMinWidth: 4, // minimum width of a cap row/column, px
        capWindow: 10, // half-width of the cap search window, px
        capSearch: 3, // cap rows examined inward from the whisker end
        minInner: 5, // bar only: minimum inward whisker length (px)
        optional: false, // validation: missing bars are warnings, not errors
    };
    const ALLOWED = new Set(Object.keys(DEFAULTS));
    const DIRECTION_ALIASES = {
        auto: 'auto',
        both: 'both',
        upper: 'upper',
        plus: 'upper',
        lower: 'lower',
        minus: 'lower',
    };

    function fail(message) {
        throw new Error(message);
    }

    function parseColor(value) {
        if (Array.isArray(value) && value.length === 3) {
            const rgb = value.map(Number);
            if (rgb.some((v) => !Number.isFinite(v) || v < 0 || v > 255)) {
                fail(`error bar colour ${JSON.stringify(value)}: use [r,g,b] in 0..255 or "#rrggbb"`);
            }
            return rgb;
        }
        const m = /^#?([0-9a-f]{6})$/i.exec(String(value == null ? '' : value).trim());
        if (!m) {
            fail(`error bar colour ${JSON.stringify(value)}: use [r,g,b] or "#rrggbb"`);
        }
        const v = parseInt(m[1], 16);
        return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    }

    function axisValue(raw) {
        if (raw === true) {
            return {};
        }
        if (typeof raw === 'string') {
            return {
                color: raw
            };
        }
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            return Object.assign({}, raw);
        }
        fail(`error bar setting ${JSON.stringify(raw)}: use true or {color, distance, directions, ...}`);
    }

    // Accept true, "y", ["x","y"], "both", or {"x": {...}, "y": {...}}.
    // Returns {x?: rawConfig, y?: rawConfig} or null when disabled.
    function normalize(raw) {
        if (raw == null || raw === false) {
            return null;
        }
        const out = {};
        const add = (axis, value) => {
            out[axis] = Object.assign({}, out[axis] || {}, axisValue(value));
        };
        if (raw === true) {
            add('y', true);
        } else if (typeof raw === 'string') {
            for (const part of raw.split(/[\s,+]+/).filter(Boolean)) {
                const key = part.toLowerCase();
                if (key === 'both' || key === 'xy') {
                    add('x', true);
                    add('y', true);
                } else if (AXES.includes(key)) {
                    add(key, true);
                } else {
                    fail(`error bar axis ${JSON.stringify(part)}: use x, y or both`);
                }
            }
        } else if (Array.isArray(raw)) {
            for (const part of raw) {
                if (typeof part !== 'string' || !AXES.includes(part.toLowerCase())) {
                    fail(`error bar axes must be "x" and/or "y" (got ${JSON.stringify(part)})`);
                }
                add(part.toLowerCase(), true);
            }
        } else if (typeof raw === 'object') {
            for (const [axis, value] of Object.entries(raw)) {
                if (!AXES.includes(axis)) {
                    fail(`errorBars: unknown key "${axis}"; use "x" and/or "y" (each true or {color, distance, directions, ...})`);
                }
                if (value == null || value === false) {
                    continue;
                }
                add(axis, value);
            }
        } else {
            fail('errorBars: use true, "x", "y", ["x","y"] or {"x": {...}, "y": {...}}');
        }
        return Object.keys(out).length ? out : null;
    }

    // Merge one axis' raw config with defaults and validate it.
    function resolveConfig(raw, chart) {
        const cfg = Object.assign({}, DEFAULTS, axisValue(raw == null ? true : raw));
        for (const key of Object.keys(cfg)) {
            if (!ALLOWED.has(key)) {
                fail(`error bar option "${key}" is unknown; allowed: ${[...ALLOWED].join(', ')}`);
            }
        }
        parseColor(cfg.color);
        const numeric = ['distance', 'window', 'gap', 'minRun', 'maxLength', 'capMinWidth',
            'capWindow', 'capSearch', 'minInner'
        ];
        for (const key of numeric) {
            cfg[key] = Number(cfg[key]);
            if (!Number.isFinite(cfg[key]) || cfg[key] < 0) {
                fail(`error bar option "${key}" must be a non-negative number`);
            }
        }
        if (cfg.window < 0 || cfg.minRun < 1 || cfg.maxLength < 1 || cfg.capMinWidth < 1) {
            fail('error bar options window>=0, minRun>=1, maxLength>=1 and capMinWidth>=1 are required');
        }
        if (cfg.bridge == null) {
            cfg.bridge = chart === 'bar' ? 2 : 12;
        } else {
            cfg.bridge = Number(cfg.bridge);
            if (!Number.isFinite(cfg.bridge) || cfg.bridge < 0) {
                fail('error bar option "bridge" must be a non-negative number');
            }
        }
        const dir = DIRECTION_ALIASES[String(cfg.directions || '').toLowerCase()];
        if (!dir) {
            fail(`error bar option "directions" must be auto, both, upper or lower (got ${JSON.stringify(cfg.directions)})`);
        }
        cfg.directions = dir;
        cfg.optional = !!cfg.optional;
        return cfg;
    }

    // Build the colour mask once per dataset and axis.
    function createDetector(imageData, width, height, cfg) {
        const rgba = imageData.data || imageData;
        const rgb = parseColor(cfg.color);
        const limit = cfg.distance * cfg.distance;
        const mask = new Uint8Array(width * height);
        const dr = rgb[0];
        const dg = rgb[1];
        const db = rgb[2];
        for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
            const a = rgba[p] - dr;
            const b = rgba[p + 1] - dg;
            const c = rgba[p + 2] - db;
            if (a * a + b * b + c * c <= limit) {
                mask[i] = 1;
            }
        }
        return {
            rgba,
            width,
            height,
            mask,
            cfg,
        };
    }

    // Walk along one pixel direction from origin and return the matched run.
    function scanDir(det, axis, origin, c, d) {
        const {
            rgba,
            width: W,
            height: H,
            mask,
            cfg
        } = det;
        const maxCoord = axis === 'y' ? H : W;
        const at = axis === 'y' ? (i) => mask[i * W + c] : (i) => mask[c * W + i];
        const o = Math.floor(origin);
        let skipped = 0;
        let started = false;
        let last = -1;
        let gap = 0;
        let matched = 0;
        for (let k = 0; k <= cfg.maxLength; k++) {
            const idx = o + d * k;
            if (idx < 0 || idx >= maxCoord) {
                break;
            }
            if (at(idx)) {
                if (!started) {
                    started = true;
                }
                last = idx;
                gap = 0;
                matched++;
            } else if (!started) {
                skipped++;
                if (skipped > cfg.bridge) {
                    return null;
                }
            } else {
                gap++;
                if (gap > cfg.gap) {
                    break;
                }
            }
        }
        if (!started) {
            return null;
        }

        // A cap is a short run perpendicular to the whisker near its end.
        // Work inward from the last matched pixel; the outermost cap row can
        // be anti-aliased and too faint for the colour mask, so allow the
        // first cap row to be a step inside the end.
        const capIdx = [];
        for (let step = 0; step <= cfg.capSearch; step++) {
            const idx = last - d * step;
            if (idx < 0 || idx >= maxCoord) {
                break;
            }
            let count = 0;
            for (let q = -cfg.capWindow; q <= cfg.capWindow; q++) {
                const p = c + q;
                if (p < 0 || p >= (axis === 'y' ? W : H)) {
                    continue;
                }
                count += axis === 'y' ? mask[idx * W + p] : mask[p * W + idx];
            }
            if (count >= cfg.capMinWidth) {
                capIdx.push(idx);
            }
        }
        let coord;
        let cap = false;
        if (capIdx.length) {
            // Darkness-weighted centre of the cap rows gives sub-pixel ends.
            let sw = 0;
            let sxw = 0;
            for (const idx of capIdx) {
                let minLum = 255;
                for (let q = -1; q <= 1; q++) {
                    const p = c + q;
                    if (p < 0 || p >= (axis === 'y' ? W : H)) {
                        continue;
                    }
                    const li = axis === 'y' ? (idx * W + p) * 4 : (p * W + idx) * 4;
                    const lum = 0.299 * rgba[li] + 0.587 * rgba[li + 1] + 0.114 * rgba[li + 2];
                    if (lum < minLum) {
                        minLum = lum;
                    }
                }
                const w = Math.max(0, 255 - minLum);
                sw += w;
                sxw += w * (idx + 0.5);
            }
            coord = sw > 0 ? sxw / sw : capIdx.reduce((s, i) => s + i + 0.5, 0) / capIdx.length;
            cap = true;
        } else {
            coord = last + 0.5;
        }
        return {
            matched,
            endIdx: last,
            coord,
            cap,
        };
    }

    // Detect the error bar(s) around one extracted point.
    // point: {x, y} in WPD pixel coordinates.
    // options.valueAt(coord): data value at a centre-line pixel coordinate;
    // options.chart: "bar" or "xy"; axis is "x" or "y".
    function detectPoint(det, axis, point, options) {
        const cfg = det.cfg;
        const chart = options.chart || 'xy';
        const valueAt = options.valueAt;
        const origin = axis === 'y' ? point.y : point.x;
        const cross = axis === 'y' ? point.x : point.y;
        const v0 = valueAt(origin);
        const vMinus = valueAt(origin - 2);
        const vPlus = valueAt(origin + 2);
        if (![v0, vMinus, vPlus].every(Number.isFinite)) {
            return {
                found: false,
                line: null,
                origin,
                sides: {
                    upper: null,
                    lower: null
                }
            };
        }
        // Pixel direction that increases the data value (handles inverted axes).
        const upperDir = vMinus > vPlus ? -1 : (vPlus > vMinus ? 1 : -1);
        const lowerDir = -upperDir;
        // On a bar, the direction that moves toward the baseline enters the bar.
        let inwardDir = null;
        if (chart === 'bar') {
            if (Math.abs(vMinus) < Math.abs(vPlus)) {
                inwardDir = -1;
            } else if (Math.abs(vPlus) < Math.abs(vMinus)) {
                inwardDir = 1;
            }
        }
        let dirs;
        if (cfg.directions === 'upper') {
            dirs = [upperDir];
        } else if (cfg.directions === 'lower') {
            dirs = [lowerDir];
        } else {
            dirs = [upperDir, lowerDir];
        }

        const c0 = Math.round(cross);
        let best = null;
        for (let c = c0 - Math.round(cfg.window); c <= c0 + Math.round(cfg.window); c++) {
            if (c < 0 || c >= (axis === 'y' ? det.width : det.height)) {
                continue;
            }
            const valid = {};
            let total = 0;
            for (const dir of dirs) {
                const res = scanDir(det, axis, origin, c, dir);
                if (!res || res.matched < cfg.minRun) {
                    continue;
                }
                // A filled bar may hide the half of a whisker that runs into
                // it.  Short dark runs at the bar top are just the bar edge,
                // not an error bar, so reject very short inward runs.
                if (chart === 'bar' && inwardDir != null && dir === inwardDir &&
                    Math.abs(res.coord - origin) < cfg.minInner) {
                    continue;
                }
                valid[dir] = res;
                total += res.matched;
            }
            const distance = Math.abs(c - cross);
            if (total > 0 && (best == null || total > best.total ||
                    (total === best.total && distance < best.distance))) {
                best = {
                    c,
                    valid,
                    total,
                    distance
                };
            }
        }

        const out = {
            found: false,
            line: null,
            origin,
            sides: {
                upper: null,
                lower: null
            }
        };
        if (best == null) {
            return out;
        }
        out.line = best.c + 0.5;
        for (const dir of dirs) {
            const res = best.valid[dir];
            if (!res) {
                continue;
            }
            const side = dir === upperDir ? 'upper' : 'lower';
            const value = valueAt(res.coord);
            if (!Number.isFinite(value)) {
                continue;
            }
            out.sides[side] = {
                value: value,
                endpoint: res.coord,
                cap: !!res.cap,
                matched: res.matched,
                line: out.line,
            };
            out.found = true;
        }
        return out;
    }

    return {
        DEFAULTS,
        parseColor,
        normalize,
        resolveConfig,
        createDetector,
        detectPoint,
    };
});
